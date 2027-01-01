<?php
if (!file_exists(__DIR__ . '/../includes/config.php') || (!file_exists(__DIR__ . '/../installed.lock') && !file_exists(__DIR__ . '/../storage/installed.lock'))) {
    header('Content-Type: application/json');
    echo json_encode(['success' => false, 'installed' => false, 'message' => 'System not installed. Please run install.php']);
    exit;
}
require_once __DIR__ . '/../includes/config.php';
require_once __DIR__ . '/../includes/functions.php';
require_once __DIR__ . '/../includes/auth.php';
require_once __DIR__ . '/../includes/encryption.php';

// Disable output buffering to allow direct streaming
while (ob_get_level() > 0) {
    @ob_end_clean();
}

$rawFile = isset($_GET['file']) ? (string) $_GET['file'] : (isset($_GET['f']) ? (string) $_GET['f'] : '');
if ($rawFile === '') {
    http_response_code(400);
    echo 'Missing file parameter';
    exit;
}

if (strpos($rawFile, chr(0)) !== false || in_array('..', explode('/', str_replace(chr(92), '/', $rawFile)), true)) {
    http_response_code(400);
    exit;
}
// Normalize and sanitize requested file path
$cleanFile = str_replace(['../', '..\\', "\0"], '', $rawFile);
$cleanFile = ltrim($cleanFile, '/\\');

// Target directory base
$baseDir = realpath(UPLOAD_DIR);
if ($baseDir === false) {
    // Fallback to relative path if UPLOAD_DIR realpath is false
    $baseDir = realpath(__DIR__ . '/../uploads');
}

if (!$baseDir) { http_response_code(404); exit; }
$fullPath = realpath($baseDir . DIRECTORY_SEPARATOR . $cleanFile);
if ($fullPath === false || strpos($fullPath, $baseDir . DIRECTORY_SEPARATOR) !== 0 || !is_file($fullPath)) {
    // If not found in uploads root, check in uploads/images, uploads/voice, uploads/files
    $altDirs = [
        $baseDir . DIRECTORY_SEPARATOR . 'images' . DIRECTORY_SEPARATOR . $cleanFile,
        $baseDir . DIRECTORY_SEPARATOR . 'voice' . DIRECTORY_SEPARATOR . $cleanFile,
        $baseDir . DIRECTORY_SEPARATOR . 'files' . DIRECTORY_SEPARATOR . $cleanFile,
    ];
    $found = false;
    foreach ($altDirs as $alt) {
        $realAlt = realpath($alt);
        if ($realAlt && strpos($realAlt, $baseDir . DIRECTORY_SEPARATOR) === 0 && is_file($realAlt)) {
            $fullPath = $realAlt;
            $found = true;
            break;
        }
    }
    if (!$found) {
        http_response_code(404);
        echo 'File not found';
        exit;
    }
}

// Check authorization:
// Avatars and default icons can be accessed publicly; chat attachments require authenticated session or valid signed token
$isPublicAvatar = in_array(basename($fullPath), ['default.png','default_group.png','default_channel.png'],true);
if (!$isPublicAvatar) {
    $token = isset($_GET['token']) ? (string) $_GET['token'] : '';
    $hasValidToken = Encryption::verifyFileToken(basename($fullPath), $token);

    // Must be either logged in or provide a valid signed HMAC token
    if (!Auth::isLoggedIn() && !$hasValidToken) {
        http_response_code(401);
        echo 'Unauthorized: Please log in to view chat media';
        exit;
    }

    if (Auth::isLoggedIn()) {
        $currentUser = Auth::getCurrentUser();
        $userId = (int) $currentUser['user_id'];
        $fileName = basename($fullPath);

        // Verify if this is an avatar/profile image (accessible to any authenticated user)
        $isUserAvatar = false;
        if ($conn && $conn instanceof mysqli) {
            $avatarStmt = $conn->prepare("SELECT 1 FROM users WHERE profile_pic LIKE ? LIMIT 1");
            if ($avatarStmt) {
                $avLike = '%' . addcslashes($fileName, '%_\\') . '%';
                $avatarStmt->bind_param("s", $avLike);
                $avatarStmt->execute();
                if ($avatarStmt->get_result()->num_rows > 0) {
                    $isUserAvatar = true;
                }
                $avatarStmt->close();
            }
        }

        // Verify if this is a profile music track saved to any user's profile (accessible to any authenticated user)
        $isProfileMusic = false;
        $audioExts = ['mp3', 'ogg', 'm4a', 'aac', 'opus', 'flac', 'wav', 'webm'];
        $fileExtLower = strtolower(pathinfo($fileName, PATHINFO_EXTENSION));
        if (!$isUserAvatar && in_array($fileExtLower, $audioExts, true) && $conn && $conn instanceof mysqli) {
            $pmStmt = @$conn->prepare("SELECT 1 FROM lc_saved_music WHERE file_url LIKE ? LIMIT 1");
            if ($pmStmt) {
                $pmLike = '%' . addcslashes($fileName, '%_\\') . '%';
                $pmStmt->bind_param("s", $pmLike);
                if (@$pmStmt->execute()) {
                    $pmRes = $pmStmt->get_result();
                    if ($pmRes && $pmRes->num_rows > 0) {
                        $isProfileMusic = true;
                    }
                }
                $pmStmt->close();
            }
        }

        // If not a user avatar or profile music track, enforce strict fail-closed message/story/token permission checks
        if (!$isUserAvatar && !$isProfileMusic && $conn && $conn instanceof mysqli) {
            $likePattern = '%' . addcslashes($fileName, '%_\\') . '%';
            $hasAccess = $hasValidToken;
            $stmt = $conn->prepare("SELECT message_id, sender_id, receiver_id, group_id, channel_id FROM messages WHERE file_url LIKE ?");
            if ($stmt) {
                $stmt->bind_param("s", $likePattern);
                $stmt->execute();
                $msgResult = $stmt->get_result();

                if (!$hasAccess && $msgResult->num_rows > 0) {
                    while ($m = $msgResult->fetch_assoc()) {
                        $senderId = (int)$m['sender_id'];
                        $receiverId = $m['receiver_id'] !== null ? (int)$m['receiver_id'] : null;
                        $groupId = $m['group_id'] !== null ? (int)$m['group_id'] : null;
                        $channelId = $m['channel_id'] !== null ? (int)$m['channel_id'] : null;

                        if ($senderId === $userId || $receiverId === $userId) {
                            $hasAccess = true;
                            break;
                        }

                        if ($groupId !== null) {
                            $checkGroup = $conn->prepare("SELECT 1 FROM group_members WHERE group_id = ? AND user_id = ? LIMIT 1");
                            if ($checkGroup) {
                                $checkGroup->bind_param("ii", $groupId, $userId);
                                $checkGroup->execute();
                                $foundGroup = $checkGroup->get_result()->num_rows > 0;
                                $checkGroup->close();
                                if ($foundGroup) {
                                    $hasAccess = true;
                                    break;
                                }
                            }
                        }

                        if ($channelId !== null) {
                            $checkChan = $conn->prepare("SELECT 1 FROM channels WHERE channel_id = ? AND (visibility = 'public' OR EXISTS(SELECT 1 FROM channel_members WHERE channel_id = ? AND user_id = ?)) LIMIT 1");
                            if ($checkChan) {
                                $checkChan->bind_param("iii", $channelId, $channelId, $userId);
                                $checkChan->execute();
                                $foundChan = $checkChan->get_result()->num_rows > 0;
                                $checkChan->close();
                                if ($foundChan) {
                                    $hasAccess = true;
                                    break;
                                }
                            }
                        }
                    }
                }
                $stmt->close();
            }

            // Allow active story media for the owner or their contacts
            if (!$hasAccess) {
                $storyStmt = @$conn->prepare(
                    "SELECT 1 FROM lc_stories s
                     WHERE s.media_url LIKE ? AND s.expires_at > NOW()
                       AND (s.user_id = ? OR EXISTS(SELECT 1 FROM contacts c WHERE c.user_id = s.user_id AND c.contact_user_id = ?))
                     LIMIT 1"
                );
                if ($storyStmt) {
                    $storyStmt->bind_param("sii", $likePattern, $userId, $userId);
                    if (@$storyStmt->execute()) {
                        $storyRes = $storyStmt->get_result();
                        if ($storyRes && $storyRes->num_rows > 0) {
                            $hasAccess = true;
                        }
                    }
                    $storyStmt->close();
                }
            }

            if (!$hasAccess) {
                http_response_code(403);
                echo 'Forbidden: You do not have permission to access this attachment.';
                exit;
            }
        }
    }
}

// Determine MIME type
$ext = strtolower(pathinfo($fullPath, PATHINFO_EXTENSION));
$mimeMap = [
    'png' => 'image/png',
    'jpg' => 'image/jpeg',
    'jpeg' => 'image/jpeg',
    'gif' => 'image/gif',
    'webp' => 'image/webp',
    'svg' => 'image/svg+xml',
    'mp3' => 'audio/mpeg',
    'ogg' => 'audio/ogg',
    'm4a' => 'audio/mp4',
    'aac' => 'audio/aac',
    'opus' => 'audio/ogg',
    'flac' => 'audio/flac',
    'wav' => 'audio/wav',
    'webm' => 'video/webm',
    'mp4' => 'video/mp4',
    'm4v' => 'video/mp4',
    'mov' => 'video/quicktime',
    'mkv' => 'video/x-matroska',
    '3gp' => 'video/3gpp',
    'pdf' => 'application/pdf',
    'txt' => 'text/plain; charset=utf-8',
    'csv' => 'text/csv; charset=utf-8',
    'json' => 'application/json',
    'zip' => 'application/zip',
    'rar' => 'application/vnd.rar',
    '7z' => 'application/x-7z-compressed',
    'tar' => 'application/x-tar',
    'gz' => 'application/gzip',
    'doc' => 'application/msword',
    'docx' => 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'xls' => 'application/vnd.ms-excel',
    'xlsx' => 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'ppt' => 'application/vnd.ms-powerpoint',
    'pptx' => 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
];

$mimeType = $mimeMap[$ext] ?? 'application/octet-stream';
$inlineTypes = ['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'audio/mpeg', 'audio/ogg', 'audio/mp4', 'audio/aac', 'audio/flac', 'audio/wav', 'video/webm', 'video/mp4', 'video/quicktime', 'video/x-matroska', 'video/3gpp', 'application/pdf'];
$disposition = in_array($mimeType, $inlineTypes, true) ? 'inline' : 'attachment';
$totalSize = Encryption::getFileSize($fullPath);
$fileName = basename($fullPath);

// Support HTTP Range requests (crucial for video/audio seeking)
$start = 0;
$end = max(0, $totalSize - 1);
$length = $totalSize;
$isRangeRequest = false;

// A browser may probe the first byte or request a suffix during a seek.
if (session_status() === PHP_SESSION_ACTIVE) session_write_close();
if ($totalSize > 0 && isset($_SERVER['HTTP_RANGE']) && preg_match('/^bytes=(\d*)-(\d*)$/iD',trim($_SERVER['HTTP_RANGE']),$matches)) {
    $isRangeRequest = true;
    if ($matches[1] === '') {
        $suffix = (int)$matches[2];
        $start = max(0, $totalSize - $suffix);
    } else {
        $start = (int)$matches[1];
        if ($matches[2] !== '') $end = min($end, (int)$matches[2]);
    }
    if ($start > $end || $start >= $totalSize) {
        http_response_code(416);
        header("Content-Range: bytes */$totalSize");
        header('Content-Length: 0');
        exit;
    }
    $length = $end - $start + 1;
}
$etag = '"' . md5($fileName . ':' . $totalSize . ':' . (@filemtime($fullPath) ?: 0)) . '"';
header("X-Content-Type-Options: nosniff");
header("Content-Security-Policy: default-src 'none'; sandbox");
header('Accept-Ranges: bytes');
header('Content-Type: ' . $mimeType);
header('Cache-Control: private, max-age=2592000, immutable');
header('ETag: ' . $etag);
header('Content-Disposition: ' . $disposition . '; filename="' . rawurlencode($fileName) . '"');

if (!$isRangeRequest && isset($_SERVER['HTTP_IF_NONE_MATCH']) && trim((string) $_SERVER['HTTP_IF_NONE_MATCH']) === $etag) {
    http_response_code(304);
    exit;
}

if ($totalSize === 0) {
    http_response_code(200);
    header('Content-Length: 0');
    exit;
}

if ($isRangeRequest) {
    http_response_code(206);
    header("Content-Range: bytes $start-$end/$totalSize");
    header("Content-Length: $length");
} else {
    http_response_code(200);
    header("Content-Length: $totalSize");
}

if ($_SERVER['REQUEST_METHOD'] === 'HEAD') exit;
Encryption::streamFile($fullPath, $start, $length);
exit;
