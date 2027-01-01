<?php
require_once __DIR__ . '/../includes/config.php';
require_once __DIR__ . '/../includes/functions.php';
require_once __DIR__ . '/../includes/auth.php';

header('Cache-Control: private, no-store');
header('Content-Type: application/json; charset=utf-8');

if (!Auth::isLoggedIn() || !($u = Auth::getCurrentUser())) {
    http_response_code(401);
    echo json_encode(['success' => false, 'message' => 'Not authenticated']);
    exit;
}

if (!function_exists('sodium_crypto_box_keypair')) {
    http_response_code(503);
    echo json_encode(['success' => false, 'message' => 'Enable PHP Sodium to use encrypted Web A messaging.']);
    exit;
}
$_SESSION['lc_box_pair'] ??= sodium_crypto_box_keypair();
$_SESSION['lc_dialog_csrf'] ??= bin2hex(random_bytes(32));

$migrationFile = __DIR__ . '/migration.php';
if (is_file($migrationFile)) {
    require_once $migrationFile;
    try {
        if (function_exists('lc_weba_migrate')) {
            lc_weba_migrate($conn);
        }
    } catch (Throwable $e) {
        error_log('Web A migration failed. SQL error number ' . (int) $e->getCode() . ': ' . $e->getMessage());
        http_response_code(503);
        echo json_encode(['success' => false, 'error' => 'schema', 'message' => 'Database migration pending. Import LiquidChat-A-Migration.sql in phpMyAdmin.']);
        exit;
    }
}

$clock = $conn->query('SELECT TIMESTAMPDIFF(SECOND, UTC_TIMESTAMP(), NOW()) AS seconds');
$offset = $clock ? (int) ($clock->fetch_assoc()['seconds'] ?? 0) : 0;
$settings = getUserSettings((int) $u['user_id'], $conn);
lc_touch_presence((int) $u['user_id'], $conn, 'online');
$safeUsername = lc_is_email_like_username($u['username'] ?? '') ? '' : (string) ($u['username'] ?? '');
$emojiStatus = null;
$esStmt = @$conn->prepare('SELECT emoji_status FROM user_settings WHERE user_id = ? LIMIT 1');
if ($esStmt) {
    $uidInt = (int) $u['user_id'];
    $esStmt->bind_param('i', $uidInt);
    if (@$esStmt->execute()) {
        $esRow = $esStmt->get_result()->fetch_assoc();
        $emojiStatus = $esRow['emoji_status'] ?? null;
    }
    $esStmt->close();
}

$savedMusic = null;
$smStmt = @$conn->prepare(
    'SELECT media_key, message_id, file_url, title, performer, duration, mime_type, file_size
     FROM lc_saved_music WHERE user_id = ? ORDER BY sort_order ASC, id DESC LIMIT 1'
);
if ($smStmt) {
    $uidInt = (int) $u['user_id'];
    $smStmt->bind_param('i', $uidInt);
    if (@$smStmt->execute()) {
        $smRow = $smStmt->get_result()->fetch_assoc();
        if ($smRow) {
            $savedMusic = $smRow;
        }
    }
    $smStmt->close();
}

echo json_encode([
    'success' => true,
    'user_id' => (int) $u['user_id'],
    'full_name' => (string) ($u['full_name'] ?? ''),
    'username' => $safeUsername,
    'bio' => (string) ($u['bio'] ?? ''),
    'profile_pic' => (string) ($u['profile_pic'] ?? 'default.png'),
    'emoji_status' => $emojiStatus,
    'saved_music' => $savedMusic,
    'offset' => $offset,
    'transport_key' => base64_encode(sodium_crypto_box_publickey($_SESSION['lc_box_pair'])),
    'transport_time' => time(),
    'token' => $_SESSION['lc_dialog_csrf'],
    'max_upload_bytes' => defined('MAX_UPLOAD_BYTES') ? (int) MAX_UPLOAD_BYTES : (100 * 1024 * 1024),
    'settings' => [
        'last_seen_privacy' => (string) ($settings['last_seen_privacy'] ?? 'everyone'),
        'profile_photo_privacy' => (string) ($settings['profile_photo_privacy'] ?? 'everyone'),
        'bio_privacy' => (string) ($settings['bio_privacy'] ?? 'everyone'),
        'notify_enabled' => (int) ($settings['notify_enabled'] ?? 1),
        'notify_show_sender' => (int) ($settings['notify_show_sender'] ?? 1),
        'notify_show_preview' => (int) ($settings['notify_show_preview'] ?? 1),
        'fast_reaction' => (string) ($settings['fast_reaction'] ?? "\u{1F44D}"),
    ],
], JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE);
