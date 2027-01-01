<?php
if (!file_exists(__DIR__ . '/../includes/config.php') || (!file_exists(__DIR__ . '/../installed.lock') && !file_exists(__DIR__ . '/../storage/installed.lock'))) {
    header('Content-Type: application/json');
    echo json_encode(['success' => false, 'installed' => false, 'message' => 'System not installed. Please run install.php']);
    exit;
}
require_once __DIR__ . '/../includes/config.php';
require_once __DIR__ . '/../includes/functions.php';
require_once __DIR__ . '/../includes/auth.php';
require_once __DIR__ . '/../includes/chat_functions.php';

header('Content-Type: application/json');

$action = isset($_GET['action']) ? (string) $_GET['action'] : '';

switch ($action) {
    case 'sync_events':
        header('Content-Type: application/json');
        header('Cache-Control: no-store, no-cache, must-revalidate, max-age=0');

        if (!Auth::isLoggedIn()) {
            http_response_code(401);
            echo json_encode(['success' => false, 'message' => 'User not authenticated']);
            exit;
        }

        $currentUser = Auth::getCurrentUser();
        $userId = (int) ($currentUser['user_id'] ?? 0);
        if (!$userId) {
            http_response_code(401);
            echo json_encode(['success' => false, 'message' => 'User not authenticated']);
            exit;
        }

        // Release PHP session lock immediately so concurrent requests/tabs do not block.
        if (session_status() === PHP_SESSION_ACTIVE) {
            session_write_close();
        }

        lc_dispatch_scheduled_messages($conn, 25);

        // Serialize cleanup per installation. Read and update the stamp under one lock.
        $stamp = @fopen(__DIR__ . '/../storage/sync-cleanup.stamp', 'c+');
        if (!$stamp || flock($stamp, LOCK_EX | LOCK_NB)) {
            try {
                $now = time();
                $last = $stamp ? (int)stream_get_contents($stamp) : 0;
                if ($last > $now || $now - $last >= 20) {
                    cleanupExpiredMessages($conn, 200);
                    $conn->query("DELETE FROM chat_activity WHERE expires_at < NOW()");
                    if ($stamp) {
                        rewind($stamp);
                        ftruncate($stamp, 0);
                        fwrite($stamp, (string)$now);
                    }
                }
            } finally {
                if ($stamp) {
                    fclose($stamp);
                }
            }
        } else {
            fclose($stamp);
        }

        $presenceParam = isset($_GET['presence']) ? strtolower(trim((string) $_GET['presence'])) : '';
        if ($presenceParam === 'online') {
            lc_touch_presence($userId, $conn, 'online');
        } elseif ($presenceParam === 'offline') {
            lc_touch_presence($userId, $conn, 'offline');
        }

        $statuses = null;
        if (!empty($_GET['with_presence'])) {
            $peerIdParam = isset($_GET['peer_id']) && is_numeric($_GET['peer_id']) ? (int) $_GET['peer_id'] : 0;
            $sStmt = $conn->prepare(
                "SELECT u.user_id, u.status, u.last_seen,
                        TIMESTAMPDIFF(SECOND, u.last_seen, NOW()) AS last_seen_age,
                        us.last_seen_privacy, us.last_seen_selected,
                        EXISTS(SELECT 1 FROM contacts c WHERE c.user_id = u.user_id AND c.contact_user_id = ?) AS is_contact
                 FROM users u
                 LEFT JOIN user_settings us ON us.user_id = u.user_id
                 WHERE u.user_id = ?
                    OR u.user_id IN (
                        SELECT contact_user_id FROM contacts WHERE user_id = ?
                        UNION
                        SELECT CASE WHEN sender_id = ? THEN receiver_id ELSE sender_id END
                        FROM messages
                        WHERE (sender_id = ? OR receiver_id = ?) AND group_id IS NULL AND channel_id IS NULL AND receiver_id IS NOT NULL
                    )
                    OR (? > 0 AND u.user_id = ?)
                 LIMIT 200"
            );
            $statuses = [];
            if ($sStmt) {
                $sStmt->bind_param("iiiiiiii", $userId, $userId, $userId, $userId, $userId, $userId, $peerIdParam, $peerIdParam);
                if ($sStmt->execute()) {
                    $sRes = $sStmt->get_result();
                    while ($sRow = $sRes->fetch_assoc()) {
                        $tUid = (int) $sRow['user_id'];
                        $canView = canViewLastSeen(
                            $userId,
                            $tUid,
                            $sRow['last_seen_privacy'] ?? 'everyone',
                            $sRow['last_seen_selected'] ?? '[]',
                            !empty($sRow['is_contact'])
                        );
                        lc_normalize_presence($sRow, $canView);
                        $statuses[] = [
                            'user_id' => $tUid,
                            'status' => $sRow['status'],
                            'last_seen' => $sRow['last_seen'],
                            'last_seen_unix' => $sRow['last_seen_unix'],
                            'last_seen_hidden' => $sRow['last_seen_hidden'],
                        ];
                    }
                }
                $sStmt->close();
            }
        }

        $since = isset($_GET['since']) && is_numeric($_GET['since']) ? (int) $_GET['since'] : 0;
        $cursorOnly = !empty($_GET['cursor_only']);
        $limit = isset($_GET['limit']) && is_numeric($_GET['limit']) ? (int) $_GET['limit'] : 200;
        $limit = max(1, min(300, $limit));

        $lastEventId = $since;
        if ($cursorOnly) {
            $stmt = $conn->prepare("SELECT MAX(event_id) as max_id FROM events WHERE user_id = ?");
            $stmt->bind_param("i", $userId);
            $stmt->execute();
            $result = $stmt->get_result();
            if ($row = $result->fetch_assoc()) {
                $lastEventId = (int) ($row['max_id'] ?? 0);
            }
            $resp = [
                'success' => true,
                'last_event_id' => $lastEventId,
                'events' => []
            ];
            if ($statuses !== null) {
                $resp['statuses'] = $statuses;
            }
            echo json_encode($resp);
            exit;
        }

        $stmt = $conn->prepare(
            "SELECT event_id, conversation_id, type, payload_json, created_at
             FROM events
             WHERE user_id = ? AND event_id > ?
             ORDER BY event_id ASC
             LIMIT ?"
        );
        $stmt->bind_param("iii", $userId, $since, $limit);
        $stmt->execute();
        $result = $stmt->get_result();

        $events = [];
        while ($row = $result->fetch_assoc()) {
            $payload = null;
            if (!empty($row['payload_json'])) {
                $decoded = json_decode($row['payload_json'], true);
                if (is_array($decoded)) {
                    $payload = $decoded;
                }
            }
            $eventId = (int) $row['event_id'];
            $events[] = [
                'event_id' => $eventId,
                'conversation_id' => (int) $row['conversation_id'],
                'type' => $row['type'],
                'payload' => $payload,
                'created_at' => $row['created_at']
            ];
            if ($eventId > $lastEventId) {
                $lastEventId = $eventId;
            }
        }

        $resp = [
            'success' => true,
            'last_event_id' => $lastEventId,
            'events' => $events
        ];
        if ($statuses !== null) {
            $resp['statuses'] = $statuses;
        }
        echo json_encode($resp);
        break;
    case 'cleanup_expired':
        header('Content-Type: application/json');
        header('Cache-Control: no-store, no-cache, must-revalidate, max-age=0');

        // Optional cron usage: define APP_CRON_TOKEN in config and call ?token=...
        $tokenRequired = defined('APP_CRON_TOKEN') ? (string) APP_CRON_TOKEN : '';
        $tokenProvided = isset($_GET['token']) ? (string) $_GET['token'] : '';

        if ($tokenRequired !== '') {
            if (!hash_equals($tokenRequired, $tokenProvided)) {
                http_response_code(403);
                echo json_encode(['success' => false, 'message' => 'Invalid token']);
                exit;
            }
        } elseif (!Auth::isLoggedIn()) {
            echo json_encode(['success' => false, 'message' => 'User not authenticated']);
            exit;
        }

        $limit = isset($_GET['limit']) ? (int) $_GET['limit'] : 500;
        $limit = max(1, min(5000, $limit));
        $removed = cleanupExpiredMessages($conn, $limit);

        echo json_encode(['success' => true, 'removed' => $removed]);
        break;
    default:
        http_response_code(404);
        echo json_encode(['success' => false, 'message' => 'Unknown action']);
        exit;
}
