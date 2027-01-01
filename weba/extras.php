<?php
/**
 * Liquid Chat Web A — Extended PHP/MySQL features:
 * emoji_status, saved_music, chat_folders, chat_wallpapers, personal_avatar, saved_gifs
 */
if (!isset($u, $conn, $action) || realpath($_SERVER['SCRIPT_FILENAME'] ?? '') === __FILE__) {
    http_response_code(404);
    exit;
}

require_once __DIR__ . '/../includes/encryption.php';

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: private, no-store');

$meId = (int) $u['user_id'];
$rawBody = (defined('LC_TRANSPORT_BODY') ? LC_TRANSPORT_BODY : file_get_contents('php://input'));
$input = json_decode($rawBody ?: '{}', true);
if (!is_array($input)) {
    $input = $_POST;
}

function lcx_json(array $payload, int $status = 200): void {
    http_response_code($status);
    echo json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE);
    exit;
}

function lcx_safe_url(string $url): string {
    $clean = trim($url);
    if ($clean === '' || preg_match('~^(?:javascript|data|vbscript|https?|ftp):~i', $clean)) {
        return '';
    }
    return substr($clean, 0, 512);
}

try {
    if ($action === 'emoji_status') {
        $op = (string) ($input['op'] ?? $_GET['op'] ?? 'get');
        if ($op === 'set') {
            $status = isset($input['emoji_status']) ? trim((string) $input['emoji_status']) : '';
            if (strlen($status) > 128) {
                $status = substr($status, 0, 128);
            }
            $chk = $conn->prepare('SELECT user_id FROM user_settings WHERE user_id = ? LIMIT 1');
            $chk->bind_param('i', $meId);
            $chk->execute();
            $exists = $chk->get_result()->num_rows > 0;
            $chk->close();
            if ($exists) {
                $st = $conn->prepare('UPDATE user_settings SET emoji_status = ? WHERE user_id = ?');
                $val = $status !== '' ? $status : null;
                $st->bind_param('si', $val, $meId);
                $st->execute();
                $st->close();
            } else {
                $st = $conn->prepare('INSERT INTO user_settings (user_id, emoji_status) VALUES (?, ?)');
                $val = $status !== '' ? $status : null;
                $st->bind_param('is', $meId, $val);
                $st->execute();
                $st->close();
            }
            lcx_json(['success' => true, 'emoji_status' => $status !== '' ? $status : null]);
        }

        $targetId = (int) ($input['user_id'] ?? $_GET['user_id'] ?? $meId);
        $st = $conn->prepare('SELECT emoji_status FROM user_settings WHERE user_id = ? LIMIT 1');
        $st->bind_param('i', $targetId);
        $st->execute();
        $row = $st->get_result()->fetch_assoc();
        $st->close();
        lcx_json(['success' => true, 'emoji_status' => $row['emoji_status'] ?? null]);
    }

    if ($action === 'birthday') {
        $op = (string) ($input['op'] ?? $_GET['op'] ?? 'get');
        if ($op === 'set') {
            $rawBday = $input['birthday'] ?? null;
            $val = null;
            if (is_array($rawBday) && isset($rawBday['day'], $rawBday['month'])) {
                $day = (int) $rawBday['day'];
                $month = (int) $rawBday['month'];
                $year = isset($rawBday['year']) && $rawBday['year'] !== '' && $rawBday['year'] !== null
                    ? (int) $rawBday['year'] : null;
                if ($day < 1 || $day > 31 || $month < 1 || $month > 12 || ($year !== null && ($year < 1900 || $year > 2100))) {
                    lcx_json(['success' => false, 'message' => 'Invalid birthday date'], 400);
                }
                $clean = ['day' => $day, 'month' => $month];
                if ($year !== null) {
                    $clean['year'] = $year;
                }
                $val = json_encode($clean);
            }
            $chk = $conn->prepare('SELECT user_id FROM user_settings WHERE user_id = ? LIMIT 1');
            $chk->bind_param('i', $meId);
            $chk->execute();
            $exists = $chk->get_result()->num_rows > 0;
            $chk->close();
            if ($exists) {
                $st = $conn->prepare('UPDATE user_settings SET birthday = ? WHERE user_id = ?');
                $st->bind_param('si', $val, $meId);
                $st->execute();
                $st->close();
            } else {
                $st = $conn->prepare('INSERT INTO user_settings (user_id, birthday) VALUES (?, ?)');
                $st->bind_param('is', $meId, $val);
                $st->execute();
                $st->close();
            }
            lcx_json(['success' => true, 'birthday' => $val ? json_decode($val, true) : null]);
        }

        $targetId = (int) ($input['user_id'] ?? $_GET['user_id'] ?? $meId);
        $st = $conn->prepare('SELECT birthday FROM user_settings WHERE user_id = ? LIMIT 1');
        $st->bind_param('i', $targetId);
        $st->execute();
        $row = $st->get_result()->fetch_assoc();
        $st->close();
        $decoded = !empty($row['birthday']) ? json_decode((string) $row['birthday'], true) : null;
        lcx_json(['success' => true, 'birthday' => is_array($decoded) ? $decoded : null]);
    }

    if ($action === 'saved_music') {
        $op = (string) ($input['op'] ?? $_GET['op'] ?? 'list');
        if ($op === 'save') {
            $mediaKey = substr(trim((string) ($input['media_key'] ?? '')), 0, 128);
            $fileUrl = lcx_safe_url((string) ($input['file_url'] ?? ''));
            if ($mediaKey === '' || $fileUrl === '') {
                lcx_json(['success' => false, 'message' => 'Missing audio reference'], 400);
            }
            $messageId = isset($input['message_id']) && is_numeric($input['message_id']) ? (int) $input['message_id'] : null;
            $title = substr(trim((string) ($input['title'] ?? 'Audio')), 0, 255);
            $performer = substr(trim((string) ($input['performer'] ?? '')), 0, 255);
            $duration = max(0, (int) ($input['duration'] ?? 0));
            $mime = substr(trim((string) ($input['mime_type'] ?? 'audio/mpeg')), 0, 100);
            $size = max(0, (int) ($input['file_size'] ?? 0));

            $st = $conn->prepare(
                'INSERT INTO lc_saved_music (user_id, media_key, message_id, file_url, title, performer, duration, mime_type, file_size)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                 ON DUPLICATE KEY UPDATE file_url = VALUES(file_url), title = VALUES(title), performer = VALUES(performer),
                    duration = VALUES(duration), mime_type = VALUES(mime_type), file_size = VALUES(file_size)'
            );
            $st->bind_param('isisssisi', $meId, $mediaKey, $messageId, $fileUrl, $title, $performer, $duration, $mime, $size);
            $st->execute();
            $st->close();
            lcx_json(['success' => true, 'media_key' => $mediaKey]);
        }

        if ($op === 'unsave') {
            $mediaKey = substr(trim((string) ($input['media_key'] ?? '')), 0, 128);
            $st = $conn->prepare('DELETE FROM lc_saved_music WHERE user_id = ? AND media_key = ?');
            $st->bind_param('is', $meId, $mediaKey);
            $st->execute();
            $st->close();
            lcx_json(['success' => true]);
        }

        $targetId = (int) ($input['user_id'] ?? $_GET['user_id'] ?? $meId);
        $offset = max(0, (int) ($input['offset'] ?? $_GET['offset'] ?? 0));
        $limit = max(1, min(100, (int) ($input['limit'] ?? $_GET['limit'] ?? 100)));
        $countSt = $conn->prepare('SELECT COUNT(*) AS cnt FROM lc_saved_music WHERE user_id = ?');
        $countSt->bind_param('i', $targetId);
        $countSt->execute();
        $totalCount = (int) ($countSt->get_result()->fetch_assoc()['cnt'] ?? 0);
        $countSt->close();
        $st = $conn->prepare(
            'SELECT media_key, message_id, file_url, title, performer, duration, mime_type, file_size, UNIX_TIMESTAMP(created_at) AS created_at_unix
             FROM lc_saved_music WHERE user_id = ? ORDER BY sort_order ASC, id DESC LIMIT ? OFFSET ?'
        );
        $st->bind_param('iii', $targetId, $limit, $offset);
        $st->execute();
        $items = $st->get_result()->fetch_all(MYSQLI_ASSOC);
        $st->close();
        lcx_json(['success' => true, 'items' => $items, 'count' => $totalCount]);
    }

    if ($action === 'chat_folders') {
        $op = (string) ($input['op'] ?? $_GET['op'] ?? 'list');
        if ($op === 'save') {
            $folderId = max(2, (int) ($input['folder_id'] ?? 0));
            $title = substr(trim((string) ($input['title'] ?? '')), 0, 64);
            if ($title === '') {
                lcx_json(['success' => false, 'message' => 'Folder title required'], 400);
            }
            $emoticon = substr(trim((string) ($input['emoticon'] ?? '')), 0, 32);
            $color = array_key_exists('color', $input) && $input['color'] !== null && $input['color'] !== '' ? (int) $input['color'] : null;
            $filterJson = json_encode($input['filter'] ?? [], JSON_UNESCAPED_UNICODE);
            $sortOrder = (int) ($input['sort_order'] ?? 0);

            $st = $conn->prepare(
                'INSERT INTO lc_chat_folders (user_id, folder_id, title, emoticon, color, filter_json, sort_order)
                 VALUES (?, ?, ?, ?, ?, ?, ?)
                 ON DUPLICATE KEY UPDATE title = VALUES(title), emoticon = VALUES(emoticon), color = VALUES(color),
                    filter_json = VALUES(filter_json), sort_order = VALUES(sort_order)'
            );
            $st->bind_param('iissisi', $meId, $folderId, $title, $emoticon, $color, $filterJson, $sortOrder);
            $st->execute();
            $st->close();
            lcx_json(['success' => true, 'folder_id' => $folderId]);
        }

        if ($op === 'delete') {
            $folderId = (int) ($input['folder_id'] ?? 0);
            $st = $conn->prepare('DELETE FROM lc_chat_folders WHERE user_id = ? AND folder_id = ?');
            $st->bind_param('ii', $meId, $folderId);
            $st->execute();
            $st->close();
            lcx_json(['success' => true]);
        }

        if ($op === 'sort') {
            $ordered = is_array($input['ordered_ids'] ?? null) ? $input['ordered_ids'] : [];
            $st = $conn->prepare('UPDATE lc_chat_folders SET sort_order = ? WHERE user_id = ? AND folder_id = ?');
            foreach ($ordered as $idx => $fid) {
                $f = (int) $fid;
                $order = (int) $idx;
                $st->bind_param('iii', $order, $meId, $f);
                $st->execute();
            }
            $st->close();
            lcx_json(['success' => true]);
        }

        $st = $conn->prepare(
            'SELECT folder_id, title, emoticon, color, filter_json, sort_order
             FROM lc_chat_folders WHERE user_id = ? ORDER BY sort_order ASC, folder_id ASC'
        );
        $st->bind_param('i', $meId);
        $st->execute();
        $rows = $st->get_result()->fetch_all(MYSQLI_ASSOC);
        $st->close();
        lcx_json(['success' => true, 'folders' => $rows]);
    }

    if ($action === 'chat_wallpapers') {
        $op = (string) ($input['op'] ?? $_GET['op'] ?? 'list');
        if ($op === 'set') {
            $chatKey = substr(trim((string) ($input['chat_key'] ?? '')), 0, 64);
            if ($chatKey === '') {
                lcx_json(['success' => false, 'message' => 'Missing chat_key'], 400);
            }
            $slug = substr(trim((string) ($input['slug'] ?? '')), 0, 128);
            $fileUrl = lcx_safe_url((string) ($input['file_url'] ?? ''));
            $isBlurred = !empty($input['is_blurred']) ? 1 : 0;
            $intensity = max(-100, min(100, (int) ($input['intensity'] ?? 50)));
            $settingsJson = json_encode($input['settings'] ?? new stdClass(), JSON_UNESCAPED_UNICODE);

            $st = $conn->prepare(
                'INSERT INTO lc_chat_wallpapers (user_id, chat_key, slug, file_url, is_blurred, intensity, settings_json)
                 VALUES (?, ?, ?, ?, ?, ?, ?)
                 ON DUPLICATE KEY UPDATE slug = VALUES(slug), file_url = VALUES(file_url),
                    is_blurred = VALUES(is_blurred), intensity = VALUES(intensity), settings_json = VALUES(settings_json)'
            );
            $st->bind_param('isssiis', $meId, $chatKey, $slug, $fileUrl, $isBlurred, $intensity, $settingsJson);
            $st->execute();
            $st->close();
            lcx_json(['success' => true]);
        }

        if ($op === 'reset') {
            $chatKey = substr(trim((string) ($input['chat_key'] ?? '')), 0, 64);
            $st = $conn->prepare('DELETE FROM lc_chat_wallpapers WHERE user_id = ? AND chat_key = ?');
            $st->bind_param('is', $meId, $chatKey);
            $st->execute();
            $st->close();
            lcx_json(['success' => true]);
        }

        $st = $conn->prepare('SELECT chat_key, slug, file_url, is_blurred, intensity, settings_json FROM lc_chat_wallpapers WHERE user_id = ?');
        $st->bind_param('i', $meId);
        $st->execute();
        $rows = $st->get_result()->fetch_all(MYSQLI_ASSOC);
        $st->close();
        lcx_json(['success' => true, 'wallpapers' => $rows]);
    }

    if ($action === 'personal_avatar') {
        $op = (string) ($input['op'] ?? $_GET['op'] ?? 'list');
        if ($op === 'set') {
            $targetId = (int) ($input['target_user_id'] ?? $_POST['target_user_id'] ?? 0);
            $fileUrl = lcx_safe_url((string) ($input['file_url'] ?? $_POST['file_url'] ?? ''));
            if ($targetId <= 0 || $fileUrl === '') {
                lcx_json(['success' => false, 'message' => 'Missing target user or photo URL'], 400);
            }
            $st = $conn->prepare(
                'INSERT INTO lc_personal_avatars (user_id, target_user_id, file_url)
                 VALUES (?, ?, ?)
                 ON DUPLICATE KEY UPDATE file_url = VALUES(file_url)'
            );
            $st->bind_param('iis', $meId, $targetId, $fileUrl);
            $st->execute();
            $st->close();
            lcx_json(['success' => true, 'target_user_id' => $targetId, 'file_url' => $fileUrl]);
        }

        if ($op === 'delete') {
            $targetId = (int) ($input['target_user_id'] ?? 0);
            $st = $conn->prepare('DELETE FROM lc_personal_avatars WHERE user_id = ? AND target_user_id = ?');
            $st->bind_param('ii', $meId, $targetId);
            $st->execute();
            $st->close();
            lcx_json(['success' => true]);
        }

        $st = $conn->prepare('SELECT target_user_id, file_url FROM lc_personal_avatars WHERE user_id = ?');
        $st->bind_param('i', $meId);
        $st->execute();
        $rows = $st->get_result()->fetch_all(MYSQLI_ASSOC);
        $st->close();
        lcx_json(['success' => true, 'avatars' => $rows]);
    }

    if ($action === 'saved_gifs') {
        $op = (string) ($input['op'] ?? $_GET['op'] ?? 'list');
        if ($op === 'save') {
            $gifKey = substr(trim((string) ($input['gif_key'] ?? '')), 0, 128);
            $fileUrl = lcx_safe_url((string) ($input['file_url'] ?? ''));
            if ($gifKey === '' || $fileUrl === '') {
                lcx_json(['success' => false, 'message' => 'Missing GIF reference'], 400);
            }
            $mime = substr(trim((string) ($input['mime_type'] ?? 'video/mp4')), 0, 100);
            $w = max(1, (int) ($input['width'] ?? 320));
            $h = max(1, (int) ($input['height'] ?? 240));
            $dur = max(0, (int) ($input['duration'] ?? 0));
            $size = max(0, (int) ($input['file_size'] ?? 0));

            $st = $conn->prepare(
                'INSERT INTO lc_saved_gifs (user_id, gif_key, file_url, mime_type, width, height, duration, file_size)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                 ON DUPLICATE KEY UPDATE file_url = VALUES(file_url), mime_type = VALUES(mime_type),
                    width = VALUES(width), height = VALUES(height), duration = VALUES(duration), file_size = VALUES(file_size)'
            );
            $st->bind_param('isssiiii', $meId, $gifKey, $fileUrl, $mime, $w, $h, $dur, $size);
            $st->execute();
            $st->close();
            lcx_json(['success' => true, 'gif_key' => $gifKey]);
        }

        if ($op === 'unsave') {
            $gifKey = substr(trim((string) ($input['gif_key'] ?? '')), 0, 128);
            $st = $conn->prepare('DELETE FROM lc_saved_gifs WHERE user_id = ? AND gif_key = ?');
            $st->bind_param('is', $meId, $gifKey);
            $st->execute();
            $st->close();
            lcx_json(['success' => true]);
        }

        $st = $conn->prepare(
            'SELECT gif_key, file_url, mime_type, width, height, duration, file_size
             FROM lc_saved_gifs WHERE user_id = ? ORDER BY id DESC LIMIT 100'
        );
        $st->bind_param('i', $meId);
        $st->execute();
        $items = $st->get_result()->fetch_all(MYSQLI_ASSOC);
        $st->close();
        lcx_json(['success' => true, 'items' => $items]);
    }

    if ($action === 'poll_todo') {
        $op = (string) ($input['op'] ?? $_GET['op'] ?? '');
        $msgId = (int) ($input['message_id'] ?? 0);
        if ($msgId <= 0) {
            lcx_json(['success' => false, 'message' => 'Missing message id'], 400);
        }

        $st = $conn->prepare('SELECT message_id, sender_id, receiver_id, group_id, channel_id, message_type, message_text, encrypted_content FROM messages WHERE message_id = ? LIMIT 1');
        $st->bind_param('i', $msgId);
        $st->execute();
        $row = $st->get_result()->fetch_assoc();
        $st->close();
        if (!$row) {
            lcx_json(['success' => false, 'message' => 'Message not found'], 404);
        }

        // Verify viewer belongs to this conversation
        $canAccess = false;
        if (!empty($row['group_id'])) {
            $gid = (int) $row['group_id'];
            $chk = $conn->prepare('SELECT 1 FROM group_members WHERE group_id = ? AND user_id = ? LIMIT 1');
            $chk->bind_param('ii', $gid, $meId);
            $chk->execute();
            $canAccess = (bool) $chk->get_result()->fetch_row();
            $chk->close();
        } elseif (!empty($row['channel_id'])) {
            $cid = (int) $row['channel_id'];
            $chk = $conn->prepare('SELECT 1 FROM channel_members WHERE channel_id = ? AND user_id = ? LIMIT 1');
            $chk->bind_param('ii', $cid, $meId);
            $chk->execute();
            $canAccess = (bool) $chk->get_result()->fetch_row();
            $chk->close();
            if (!$canAccess) {
                $chk2 = $conn->prepare("SELECT 1 FROM channels WHERE id = ? AND visibility = 'public' LIMIT 1");
                $chk2->bind_param('i', $cid);
                $chk2->execute();
                $canAccess = (bool) $chk2->get_result()->fetch_row();
                $chk2->close();
            }
        } else {
            $canAccess = ((int) $row['sender_id'] === $meId || (int) $row['receiver_id'] === $meId);
        }
        if (!$canAccess) {
            lcx_json(['success' => false, 'message' => 'Access denied'], 403);
        }

        $msgType = (string) $row['message_type'];
        $rawPayload = Encryption::decryptMessage((string) ($row['encrypted_content'] ?? ''));
        if ($rawPayload === '') {
            $rawPayload = (string) ($row['message_text'] ?? '');
        }
        $payload = json_decode($rawPayload, true);
        if (!is_array($payload)) {
            lcx_json(['success' => false, 'message' => 'Invalid interactive payload'], 400);
        }

        $savePayload = static function (array $next) use ($conn, $msgId): void {
            $encoded = json_encode($next, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
            $encrypted = Encryption::encryptMessage($encoded);
            $contentHash = hash('sha256', $encoded);
            $up = $conn->prepare('UPDATE messages SET encrypted_content = ?, content_hash = ?, message_text = NULL WHERE message_id = ?');
            $up->bind_param('ssi', $encrypted, $contentHash, $msgId);
            $up->execute();
            $up->close();
        };

        $recomputePoll = static function (array $p): array {
            $votes = isset($p['votes']) && is_array($p['votes']) ? $p['votes'] : [];
            $answers = isset($p['poll']['answers']) && is_array($p['poll']['answers']) ? $p['poll']['answers'] : [];
            $counts = [];
            foreach ($answers as $ans) {
                $opt = (string) ($ans['option'] ?? '');
                if ($opt !== '') $counts[$opt] = 0;
            }
            $recentVoters = [];
            foreach ($votes as $uid => $opts) {
                if (!is_array($opts) || empty($opts)) continue;
                $recentVoters[] = (string) $uid;
                foreach ($opts as $opt) {
                    $o = (string) $opt;
                    if (isset($counts[$o])) $counts[$o]++;
                }
            }
            $resultByOption = [];
            foreach ($counts as $opt => $cnt) {
                $resultByOption[$opt] = [
                    'option' => $opt,
                    'votersCount' => $cnt,
                ];
            }
            if (!isset($p['results']) || !is_array($p['results'])) $p['results'] = [];
            $p['results']['totalVoters'] = count($recentVoters);
            $p['results']['recentVoterIds'] = array_slice(array_reverse($recentVoters), 0, 3);
            $p['results']['resultByOption'] = $resultByOption;
            $p['votes'] = $votes;
            return $p;
        };

        if ($msgType === 'poll' && !empty($payload['lc_poll'])) {
            if ($op === 'vote') {
                if (!empty($payload['poll']['isClosed'])) {
                    lcx_json(['success' => false, 'message' => 'Poll is closed'], 400);
                }
                $opts = isset($input['options']) && is_array($input['options'])
                    ? array_values(array_unique(array_map('strval', $input['options'])))
                    : [];
                if (empty($payload['poll']['isMultipleChoice']) && count($opts) > 1) {
                    $opts = [reset($opts)];
                }
                $validOpts = array_column($payload['poll']['answers'] ?? [], 'option');
                $opts = array_values(array_filter($opts, static fn($o) => in_array($o, $validOpts, true)));
                if (!isset($payload['votes']) || !is_array($payload['votes'])) $payload['votes'] = [];
                if (empty($opts)) {
                    unset($payload['votes'][(string) $meId]);
                } else {
                    $payload['votes'][(string) $meId] = $opts;
                }
                $payload = $recomputePoll($payload);
                $savePayload($payload);
                lcx_json(['success' => true, 'data' => $payload]);
            }
            if ($op === 'close') {
                if ((int) $row['sender_id'] !== $meId) {
                    lcx_json(['success' => false, 'message' => 'Only creator can close poll'], 403);
                }
                $payload['poll']['isClosed'] = true;
                $payload = $recomputePoll($payload);
                $savePayload($payload);
                lcx_json(['success' => true, 'data' => $payload]);
            }
            if ($op === 'append_answer') {
                $ansText = trim((string) ($input['text'] ?? ''));
                if ($ansText === '') {
                    lcx_json(['success' => false, 'message' => 'Empty option'], 400);
                }
                $answers = isset($payload['poll']['answers']) && is_array($payload['poll']['answers']) ? $payload['poll']['answers'] : [];
                $newOpt = (string) count($answers);
                $answers[] = [
                    'text' => ['text' => substr($ansText, 0, 120)],
                    'option' => $newOpt,
                    'addedBy' => (string) $meId,
                ];
                $payload['poll']['answers'] = $answers;
                $payload = $recomputePoll($payload);
                $savePayload($payload);
                lcx_json(['success' => true, 'data' => $payload]);
            }
            if ($op === 'voters') {
                $opt = (string) ($input['option'] ?? '');
                $votes = isset($payload['votes']) && is_array($payload['votes']) ? $payload['votes'] : [];
                $voterIds = [];
                foreach ($votes as $uid => $opts) {
                    if (is_array($opts) && in_array($opt, array_map('strval', $opts), true)) {
                        $voterIds[] = (string) $uid;
                    }
                }
                lcx_json(['success' => true, 'voter_ids' => $voterIds]);
            }
        }

        if ($msgType === 'todo' && !empty($payload['lc_todo'])) {
            $todo = isset($payload['todo']) && is_array($payload['todo']) ? $payload['todo'] : ['title' => ['text' => ''], 'items' => []];
            $completions = isset($payload['completions']) && is_array($payload['completions']) ? $payload['completions'] : [];
            $isOwner = ((int) $row['sender_id'] === $meId);

            if ($op === 'toggle_todo') {
                if (!$isOwner && empty($todo['othersCanComplete'])) {
                    lcx_json(['success' => false, 'message' => 'Only creator can check items'], 403);
                }
                $completedIds = isset($input['completed_ids']) && is_array($input['completed_ids']) ? array_map('intval', $input['completed_ids']) : [];
                $incompletedIds = isset($input['incompleted_ids']) && is_array($input['incompleted_ids']) ? array_map('intval', $input['incompleted_ids']) : [];
                $existing = [];
                foreach ($completions as $c) {
                    $cid = (int) ($c['itemId'] ?? 0);
                    if ($cid > 0 && !in_array($cid, $incompletedIds, true)) {
                        $existing[$cid] = $c;
                    }
                }
                $now = time();
                foreach ($completedIds as $cid) {
                    if ($cid > 0 && !isset($existing[$cid])) {
                        $existing[$cid] = [
                            'itemId' => $cid,
                            'completedBy' => (string) $meId,
                            'completedAt' => $now,
                        ];
                    }
                }
                $payload['completions'] = array_values($existing);
                $savePayload($payload);
                lcx_json(['success' => true, 'data' => $payload]);
            }
            if ($op === 'append_todo') {
                if (!$isOwner && empty($todo['othersCanAppend'])) {
                    lcx_json(['success' => false, 'message' => 'Only creator can add items'], 403);
                }
                $newItems = isset($input['items']) && is_array($input['items']) ? $input['items'] : [];
                $items = isset($todo['items']) && is_array($todo['items']) ? $todo['items'] : [];
                $maxId = 0;
                foreach ($items as $it) {
                    $maxId = max($maxId, (int) ($it['id'] ?? 0));
                }
                foreach ($newItems as $it) {
                    $titleObj = is_array($it['title'] ?? null) ? $it['title'] : ['text' => (string) ($it['title'] ?? '')];
                    if (trim((string) ($titleObj['text'] ?? '')) === '') continue;
                    $maxId++;
                    $items[] = ['id' => $maxId, 'title' => $titleObj];
                }
                $todo['items'] = $items;
                $payload['todo'] = $todo;
                $savePayload($payload);
                lcx_json(['success' => true, 'data' => $payload]);
            }
            if ($op === 'edit_todo') {
                if (!$isOwner) {
                    lcx_json(['success' => false, 'message' => 'Only creator can edit checklist'], 403);
                }
                $nextTodo = isset($input['todo']) && is_array($input['todo']) ? $input['todo'] : null;
                if ($nextTodo) {
                    $payload['todo'] = $nextTodo;
                    $savePayload($payload);
                }
                lcx_json(['success' => true, 'data' => $payload]);
            }
        }

        lcx_json(['success' => false, 'message' => 'Unsupported poll/todo operation'], 400);
    }

    lcx_json(['success' => false, 'message' => 'Unknown extras action'], 404);
} catch (Throwable $e) {
    error_log('Web A extras error (' . $action . '): ' . $e->getMessage());
    lcx_json(['success' => false, 'message' => 'Could not complete request'], 500);
}
