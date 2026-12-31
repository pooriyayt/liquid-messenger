<?php
// Authenticated CSRF-protected bridge routing Web A through our PHP/MySQL backend.
require_once __DIR__ . '/../includes/config.php';
require_once __DIR__ . '/../includes/functions.php';
require_once __DIR__ . '/../includes/auth.php';

header('Cache-Control: private, no-store');

if (!Auth::isLoggedIn() || !($u = Auth::getCurrentUser())
    || (int) ($_SERVER['HTTP_X_LIQUID_ACCOUNT'] ?? 0) !== (int) $u['user_id']
    || empty($_SESSION['lc_dialog_csrf'])
    || !hash_equals($_SESSION['lc_dialog_csrf'], $_SERVER['HTTP_X_DIALOG_TOKEN'] ?? '')) {
    http_response_code(401);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode(['success' => false, 'message' => 'Session changed', 'code' => 'SESSION_CHANGED']);
    exit;
}

if (($_GET['action'] ?? '') !== 'upload') {
    require_once __DIR__ . '/transport.php';
    lc_open_transport();
}
define('LC_WEBA_REQUEST', true);
$action = (string) ($_GET['action'] ?? '');

if (in_array($action, ['manage', 'emotes', 'find', 'forward'], true)) {
    require __DIR__ . '/features.php';
    require __DIR__ . '/../api/main.php';
    exit;
}

if (in_array($action, ['emoji_status', 'birthday', 'saved_music', 'chat_folders', 'chat_wallpapers', 'personal_avatar', 'saved_gifs', 'poll_todo'], true)) {
    require __DIR__ . '/extras.php';
    exit;
}

if ($action === 'upload') {
    require __DIR__ . '/../api/upload.php';
    exit;
}

if ($action === 'sync_events') {
    require __DIR__ . '/../api/sync.php';
    exit;
}

$allowedMain = [
    'messages', 'messages_history', 'send_message', 'edit_message', 'delete_message',
    'mark_seen', 'conversations', 'contacts', 'dialog_preference', 'pin_chat',
    'search_users', 'activity', 'add_reaction', 'get_reactions', 'update_profile',
    'update_profile_pic', 'add_contact', 'save_contact', 'update_contact_nickname',
    'delete_contact', 'delete_chat', 'chat_clear', 'pin_message', 'pinned_message',
    'create_group', 'create_channel', 'join_group', 'join_channel',
    'group_members', 'channel_members', 'group', 'user_profile', 'settings',
    'sessions', 'disappearing', 'update_status', 'current_user',
];

if (!in_array($action, $allowedMain, true)) {
    http_response_code(404);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode(['success' => false, 'message' => 'Unknown action']);
    exit;
}

require __DIR__ . '/../api/main.php';
