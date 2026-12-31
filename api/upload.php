<?php
ob_start();
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: private, no-store');

$lcUploadResponded = false;
function lc_upload_json(array $payload, int $status = 200): void {
    global $lcUploadResponded;
    $lcUploadResponded = true;
    while (ob_get_level() > 0) {
        @ob_end_clean();
    }
    if (!headers_sent()) {
        http_response_code($status);
        header('Content-Type: application/json; charset=utf-8');
        header('Cache-Control: private, no-store');
    }
    echo json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE);
    exit;
}

register_shutdown_function(static function (): void {
    global $lcUploadResponded;
    if ($lcUploadResponded) {
        return;
    }
    $err = error_get_last();
    if ($err && in_array($err['type'], [E_ERROR, E_PARSE, E_CORE_ERROR, E_COMPILE_ERROR, E_USER_ERROR], true)) {
        error_log('Upload fatal: ' . $err['message'] . ' in ' . $err['file'] . ':' . $err['line']);
        lc_upload_json([
            'success' => false,
            'message' => 'Server error while processing upload',
            'code' => 'UPLOAD_FATAL',
        ], 500);
    }
});

if (!file_exists(__DIR__ . '/../includes/config.php') || (!file_exists(__DIR__ . '/../installed.lock') && !file_exists(__DIR__ . '/../storage/installed.lock'))) {
    lc_upload_json(['success' => false, 'installed' => false, 'message' => 'System not installed. Please run install.php'], 503);
}
require_once __DIR__ . '/../includes/config.php';
require_once __DIR__ . '/../includes/functions.php';
require_once __DIR__ . '/../includes/auth.php';
require_once __DIR__ . '/../includes/encryption.php';

$action = isset($_GET['action']) ? (string) $_GET['action'] : '';
if ($action !== 'upload') {
    lc_upload_json(['success' => false, 'message' => 'Unknown action'], 404);
}

if (!Auth::isLoggedIn()) {
    lc_upload_json(['success' => false, 'message' => 'User not authenticated', 'code' => 'UNAUTHENTICATED'], 401);
}

function lc_upload_detect_mime_type($filePath, $fallback)
{
    if (function_exists('finfo_open')) {
        $finfo = finfo_open(FILEINFO_MIME_TYPE);
        if ($finfo) {
            $detected = finfo_file($finfo, $filePath);
            finfo_close($finfo);
            if (is_string($detected) && $detected !== '') {
                return $detected;
            }
        }
    }
    return $fallback;
}

function lc_upload_allowed_image_extensions()
{
    return [
        'image/jpeg' => ['jpg', 'jpeg'],
        'image/png' => ['png'],
        'image/gif' => ['gif'],
        'image/webp' => ['webp'],
    ];
}

function lc_upload_is_allowed_image_extension($mimeType, $extension)
{
    $allowed = lc_upload_allowed_image_extensions();
    return isset($allowed[$mimeType]) && in_array($extension, $allowed[$mimeType], true);
}

function lc_upload_normalize_extension($name)
{
    $extension = strtolower((string) pathinfo((string) $name, PATHINFO_EXTENSION));
    return $extension === 'jpg' ? 'jpeg' : $extension;
}

function lc_upload_safe_original_name($name)
{
    $name = basename((string) $name);
    $name = preg_replace('/[^A-Za-z0-9._-]/', '_', $name);
    return $name !== '' ? $name : 'upload.bin';
}

function lc_upload_apply_orientation($image, $orientation)
{
    if (!$image) {
        return $image;
    }
    switch ((int) $orientation) {
        case 2:
            if (function_exists('imageflip')) {
                imageflip($image, IMG_FLIP_HORIZONTAL);
            }
            break;
        case 3:
            $image = imagerotate($image, 180, 0);
            break;
        case 4:
            if (function_exists('imageflip')) {
                imageflip($image, IMG_FLIP_VERTICAL);
            }
            break;
        case 5:
            $image = imagerotate($image, -90, 0);
            if (function_exists('imageflip')) {
                imageflip($image, IMG_FLIP_HORIZONTAL);
            }
            break;
        case 6:
            $image = imagerotate($image, -90, 0);
            break;
        case 7:
            $image = imagerotate($image, 90, 0);
            if (function_exists('imageflip')) {
                imageflip($image, IMG_FLIP_HORIZONTAL);
            }
            break;
        case 8:
            $image = imagerotate($image, 90, 0);
            break;
    }
    return $image;
}

function lc_upload_get_jpeg_orientation($filePath)
{
    if (!function_exists('exif_read_data')) {
        return 1;
    }
    $exif = @exif_read_data($filePath);
    return is_array($exif) && !empty($exif['Orientation']) ? (int) $exif['Orientation'] : 1;
}

function lc_upload_validate_image_file($filePath, $mimeType, $extension)
{
    $imageInfo = @getimagesize($filePath);
    if (!is_array($imageInfo) || empty($imageInfo['mime'])) {
        return false;
    }

    $imageMimeType = strtolower(trim((string) $imageInfo['mime']));
    $allowed = lc_upload_allowed_image_extensions();
    if (!isset($allowed[$imageMimeType])) {
        return false;
    }

    // Trust detected image magic bytes over a potentially mismatched browser/screenshot extension
    return true;
}

function lc_upload_extension_for_mime(string $mimeType, string $fallbackExt): string {
    $map = [
        'image/jpeg' => 'jpg',
        'image/png' => 'png',
        'image/gif' => 'gif',
        'image/webp' => 'webp',
    ];
    return $map[$mimeType] ?? $fallbackExt;
}

function lc_upload_error_message(int $errorCode, int $maxBytes): string {
    switch ($errorCode) {
        case UPLOAD_ERR_INI_SIZE:
            return 'File exceeds server upload_max_filesize (' . ini_get('upload_max_filesize') . ')';
        case UPLOAD_ERR_FORM_SIZE:
            return lc_get_upload_limit_label($maxBytes);
        case UPLOAD_ERR_PARTIAL:
            return 'Upload was interrupted before completion. Please retry.';
        case UPLOAD_ERR_NO_FILE:
            return 'No file was received by the server.';
        case UPLOAD_ERR_NO_TMP_DIR:
            return 'Server temporary upload folder is missing.';
        case UPLOAD_ERR_CANT_WRITE:
            return 'Server failed to write the uploaded file to disk.';
        case UPLOAD_ERR_EXTENSION:
            return 'Upload was blocked by a server PHP extension.';
        default:
            return 'File upload error (code ' . $errorCode . ')';
    }
}

function lc_upload_mime_from_extension(string $ext): ?string {
    $map = [
        'jpg' => 'image/jpeg', 'jpeg' => 'image/jpeg', 'png' => 'image/png',
        'gif' => 'image/gif', 'webp' => 'image/webp',
        'mp3' => 'audio/mpeg', 'wav' => 'audio/wav', 'ogg' => 'audio/ogg',
        'opus' => 'audio/ogg', 'm4a' => 'audio/mp4', 'aac' => 'audio/aac',
        'flac' => 'audio/flac', 'webm' => 'video/webm', 'mp4' => 'video/mp4',
        'm4v' => 'video/mp4', 'mov' => 'video/quicktime', 'mkv' => 'video/x-matroska',
        '3gp' => 'video/3gpp',
    ];
    return $map[$ext] ?? null;
}

function lc_upload_create_truecolor_copy($sourceImage, $mimeType)
{
    $width = imagesx($sourceImage);
    $height = imagesy($sourceImage);
    $copy = imagecreatetruecolor($width, $height);
    if (!$copy) {
        return false;
    }

    if ($mimeType === 'image/png' || $mimeType === 'image/gif' || $mimeType === 'image/webp') {
        imagealphablending($copy, false);
        imagesavealpha($copy, true);
        $transparent = imagecolorallocatealpha($copy, 0, 0, 0, 127);
        imagefilledrectangle($copy, 0, 0, $width, $height, $transparent);
    }

    if (!imagecopy($copy, $sourceImage, 0, 0, 0, 0, $width, $height)) {
        imagedestroy($copy);
        return false;
    }

    return $copy;
}

function lc_upload_jpeg_contains_metadata($filePath)
{
    $data = @file_get_contents($filePath);
    if ($data === false || strlen($data) < 4 || substr($data, 0, 2) !== "\xFF\xD8") {
        return true;
    }

    $length = strlen($data);
    $offset = 2;
    while ($offset + 4 <= $length) {
        if ($data[$offset] !== "\xFF") {
            break;
        }
        while ($offset < $length && $data[$offset] === "\xFF") {
            $offset++;
        }
        if ($offset >= $length) {
            break;
        }

        $marker = ord($data[$offset]);
        $offset++;
        if ($marker === 0xD9 || $marker === 0xDA) {
            break;
        }
        if ($offset + 2 > $length) {
            break;
        }

        $segmentLength = unpack('n', substr($data, $offset, 2))[1] ?? 0;
        if ($segmentLength < 2 || $offset + $segmentLength > $length) {
            return true;
        }

        $payload = substr($data, $offset + 2, $segmentLength - 2);
        if ($marker === 0xE1 && (
            strncmp($payload, "Exif\x00\x00", 6) === 0 ||
            strncmp($payload, "http://ns.adobe.com/xap/1.0/\x00", 29) === 0
        )) {
            return true;
        }
        if ($marker === 0xE2 && (
            strncmp($payload, "ICC_PROFILE\x00", 12) === 0 ||
            strncmp($payload, "MPF\x00", 4) === 0
        )) {
            return true;
        }
        if ($marker === 0xED && strncmp($payload, "Photoshop 3.0\x00", 14) === 0) {
            return true;
        }
        if ($marker === 0xFE && trim($payload, "\x00") !== '') {
            return true;
        }

        $offset += $segmentLength;
    }

    if (function_exists('exif_read_data')) {
        $exif = @exif_read_data($filePath);
        if (is_array($exif)) {
            foreach ($exif as $key => $value) {
                if (is_string($key) && $key !== 'FileName' && $key !== 'FileDateTime' && $key !== 'FileSize' && $key !== 'FileType' && $key !== 'MimeType' && $key !== 'SectionsFound' && $value !== null && $value !== '') {
                    return true;
                }
            }
        }
    }

    return false;
}

function lc_upload_png_contains_metadata($filePath)
{
    $data = @file_get_contents($filePath);
    $signature = "\x89PNG\r\n\x1A\n";
    if ($data === false || substr($data, 0, 8) !== $signature) {
        return true;
    }

    $length = strlen($data);
    $offset = 8;
    while ($offset + 12 <= $length) {
        $chunkLength = unpack('N', substr($data, $offset, 4))[1];
        $chunkType = substr($data, $offset + 4, 4);
        $chunkTotal = 12 + $chunkLength;
        if ($offset + $chunkTotal > $length) {
            return true;
        }
        if (in_array($chunkType, ['tEXt', 'zTXt', 'iTXt', 'eXIf', 'iCCP', 'tIME'], true)) {
            return true;
        }
        $offset += $chunkTotal;
        if ($chunkType === 'IEND') {
            return false;
        }
    }

    return true;
}

function lc_upload_gif_contains_metadata($filePath)
{
    $data = @file_get_contents($filePath);
    if ($data === false || (substr($data, 0, 6) !== 'GIF87a' && substr($data, 0, 6) !== 'GIF89a')) {
        return true;
    }

    $length = strlen($data);
    if ($length < 13) {
        return true;
    }

    $offset = 13;
    $packed = ord($data[10]);
    if ($packed & 0x80) {
        $offset += 3 * (2 ** (($packed & 0x07) + 1));
        if ($offset > $length) {
            return true;
        }
    }

    while ($offset < $length) {
        $byte = ord($data[$offset]);
        if ($byte === 0x3B) {
            return false;
        }
        if ($byte === 0x21) {
            if ($offset + 2 > $length) {
                return true;
            }
            $label = ord($data[$offset + 1]);
            if ($label === 0xFE) {
                return true;
            }
            if ($label === 0xFF) {
                $blockSize = ord($data[$offset + 2] ?? "\x00");
                $identifier = $blockSize >= 11 ? substr($data, $offset + 3, 11) : '';
                if ($identifier !== 'NETSCAPE2.0' && $identifier !== 'ANIMEXTS1.0') {
                    return true;
                }
            }
            $offset += 2;
            while ($offset < $length) {
                $blockLen = ord($data[$offset]);
                $offset++;
                if ($blockLen === 0) {
                    break;
                }
                $offset += $blockLen;
                if ($offset > $length) {
                    return true;
                }
            }
            continue;
        }
        if ($byte === 0x2C) {
            if ($offset + 10 > $length) {
                return true;
            }
            $packedField = ord($data[$offset + 9]);
            $offset += 10;
            if ($packedField & 0x80) {
                $offset += 3 * (2 ** (($packedField & 0x07) + 1));
                if ($offset > $length) {
                    return true;
                }
            }
            if ($offset >= $length) {
                return true;
            }
            $offset++;
            while ($offset < $length) {
                $blockLen = ord($data[$offset]);
                $offset++;
                if ($blockLen === 0) {
                    break;
                }
                $offset += $blockLen;
                if ($offset > $length) {
                    return true;
                }
            }
            continue;
        }
        return true;
    }

    return true;
}

function lc_upload_webp_contains_metadata($filePath)
{
    $data = @file_get_contents($filePath);
    if ($data === false || strlen($data) < 12 || substr($data, 0, 4) !== 'RIFF' || substr($data, 8, 4) !== 'WEBP') {
        return true;
    }

    $length = strlen($data);
    $offset = 12;
    while ($offset + 8 <= $length) {
        $chunkType = substr($data, $offset, 4);
        $chunkLength = unpack('V', substr($data, $offset + 4, 4))[1];
        $paddedLength = $chunkLength + ($chunkLength % 2);
        if ($offset + 8 + $paddedLength > $length) {
            return true;
        }
        if (in_array($chunkType, ['EXIF', 'XMP ', 'ICCP'], true)) {
            return true;
        }
        $offset += 8 + $paddedLength;
    }

    return false;
}

function lc_upload_file_contains_metadata($filePath, $mimeType)
{
    switch ($mimeType) {
        case 'image/jpeg':
            return lc_upload_jpeg_contains_metadata($filePath);
        case 'image/png':
            return lc_upload_png_contains_metadata($filePath);
        case 'image/gif':
            return lc_upload_gif_contains_metadata($filePath);
        case 'image/webp':
            return lc_upload_webp_contains_metadata($filePath);
        default:
            return true;
    }
}

function lc_upload_write_imagick_image($imagick, $destinationPath, $mimeType)
{
    switch ($mimeType) {
        case 'image/jpeg':
            $imagick->setImageFormat('jpeg');
            $imagick->setImageCompressionQuality(92);
            break;
        case 'image/png':
            $imagick->setImageFormat('png');
            $imagick->setOption('png:compression-level', '6');
            break;
        case 'image/gif':
            $imagick->setImageFormat('gif');
            break;
        case 'image/webp':
            $imagick->setImageFormat('webp');
            $imagick->setImageCompressionQuality(85);
            break;
    }

    if ($mimeType === 'image/gif' && method_exists($imagick, 'writeImages')) {
        return $imagick->writeImages($destinationPath, true);
    }

    return $imagick->writeImage($destinationPath);
}

function lc_upload_clear_imagick_metadata($imagick, $mimeType)
{
    if ($mimeType === 'image/jpeg' && method_exists($imagick, 'autoOrient')) {
        $imagick->autoOrient();
    }

    $imagick->stripImage();
    if (method_exists($imagick, 'profileImage')) {
        try {
            $imagick->profileImage('*', null);
        } catch (Exception $exception) {
        }
    }

    $properties = [
        'exif:*',
        'iptc:*',
        'xmp:*',
        'photoshop:*',
        'comment',
        'label',
    ];
    foreach ($properties as $property) {
        try {
            $imagick->setImageProperty($property, '');
        } catch (Exception $exception) {
        }
    }

    if (method_exists($imagick, 'setImageOrientation')) {
        try {
            $imagick->setImageOrientation(Imagick::ORIENTATION_TOPLEFT);
        } catch (Exception $exception) {
        }
    }
}

function lc_upload_strip_image_metadata_imagick($sourcePath, $destinationPath, $mimeType)
{
    if (!class_exists('Imagick')) {
        return false;
    }

    try {
        $imagick = new Imagick();
        $imagick->readImage($sourcePath);
        $isGif = $mimeType === 'image/gif';
        if ($isGif && method_exists($imagick, 'coalesceImages')) {
            $imagick = $imagick->coalesceImages();
        }

        foreach ($imagick as $frame) {
            lc_upload_clear_imagick_metadata($frame, $mimeType);
        }

        $result = lc_upload_write_imagick_image($imagick, $destinationPath, $mimeType);
        $imagick->clear();
        $imagick->destroy();
        return (bool) $result;
    } catch (Exception $exception) {
        return false;
    }
}

function lc_upload_strip_image_metadata_gd($sourcePath, $destinationPath, $mimeType)
{
    if (!extension_loaded('gd')) {
        return false;
    }

    switch ($mimeType) {
        case 'image/jpeg':
            if (!function_exists('imagecreatefromjpeg')) {
                return false;
            }
            $source = @imagecreatefromjpeg($sourcePath);
            break;
        case 'image/png':
            if (!function_exists('imagecreatefrompng')) {
                return false;
            }
            $source = @imagecreatefrompng($sourcePath);
            break;
        case 'image/gif':
            if (!function_exists('imagecreatefromgif')) {
                return false;
            }
            $source = @imagecreatefromgif($sourcePath);
            break;
        case 'image/webp':
            if (!function_exists('imagecreatefromwebp')) {
                return false;
            }
            $source = @imagecreatefromwebp($sourcePath);
            break;
        default:
            return false;
    }

    if (!$source) {
        return false;
    }

    if ($mimeType === 'image/jpeg') {
        $source = lc_upload_apply_orientation($source, lc_upload_get_jpeg_orientation($sourcePath));
    }

    $copy = lc_upload_create_truecolor_copy($source, $mimeType);
    imagedestroy($source);
    if (!$copy) {
        return false;
    }

    switch ($mimeType) {
        case 'image/jpeg':
            $result = imagejpeg($copy, $destinationPath, 92);
            break;
        case 'image/png':
            $result = imagepng($copy, $destinationPath, 6);
            break;
        case 'image/gif':
            $palette = imagecreatetruecolor(imagesx($copy), imagesy($copy));
            if ($palette) {
                imagealphablending($palette, false);
                imagesavealpha($palette, true);
                $transparent = imagecolorallocatealpha($palette, 0, 0, 0, 127);
                imagefilledrectangle($palette, 0, 0, imagesx($copy), imagesy($copy), $transparent);
                imagecopy($palette, $copy, 0, 0, 0, 0, imagesx($copy), imagesy($copy));
                imagetruecolortopalette($palette, true, 256);
                $result = imagegif($palette, $destinationPath);
                imagedestroy($palette);
            } else {
                $result = imagegif($copy, $destinationPath);
            }
            break;
        case 'image/webp':
            $result = imagewebp($copy, $destinationPath, 85);
            break;
        default:
            $result = false;
            break;
    }

    imagedestroy($copy);
    return (bool) $result;
}

function lc_upload_process_image_without_metadata($sourcePath, $destinationPath, $mimeType)
{
    $mimeType = strtolower(trim(explode(';', (string) $mimeType)[0]));
    if (lc_upload_strip_image_metadata_imagick($sourcePath, $destinationPath, $mimeType)
        && is_file($destinationPath) && filesize($destinationPath) > 0) {
        return true;
    }

    if (lc_upload_strip_image_metadata_gd($sourcePath, $destinationPath, $mimeType)
        && is_file($destinationPath) && filesize($destinationPath) > 0) {
        return true;
    }

    // Minimal shared hosts without GD/Imagick: preserve validated image bytes safely
    if (!extension_loaded('gd') && !class_exists('Imagick')) {
        $info = @getimagesize($sourcePath);
        if (is_array($info) && !empty($info['mime']) && strtolower($info['mime']) === $mimeType) {
            return @move_uploaded_file($sourcePath, $destinationPath) || @copy($sourcePath, $destinationPath);
        }
    }

    return false;
}

function strip_mp4_metadata($filePath)
{
    $data = @file_get_contents($filePath);
    if ($data === false) {
        return false;
    }

    $modified = false;
    $offset = 0;
    $length = strlen($data);

    while ($offset + 8 <= $length) {
        $boxSize = unpack('N', substr($data, $offset, 4))[1];
        $boxType = substr($data, $offset + 4, 4);
        if ($boxSize < 8) {
            break;
        }
        if ($boxType === 'udta') {
            $emptyBox = pack('N', 8) . 'free';
            $data = substr($data, 0, $offset) . $emptyBox . str_repeat("\x00", $boxSize - 8) . substr($data, $offset + $boxSize);
            $modified = true;
        }
        if ($boxType === 'moov') {
            $innerOffset = $offset + 8;
            $innerEnd = $offset + $boxSize;
            while ($innerOffset + 8 <= $innerEnd) {
                $innerSize = unpack('N', substr($data, $innerOffset, 4))[1];
                $innerType = substr($data, $innerOffset + 4, 4);
                if ($innerSize < 8) {
                    break;
                }
                if ($innerType === 'udta') {
                    $emptyBox = pack('N', 8) . 'free';
                    $data = substr($data, 0, $innerOffset) . $emptyBox . str_repeat("\x00", $innerSize - 8) . substr($data, $innerOffset + $innerSize);
                    $modified = true;
                }
                $innerOffset += $innerSize;
            }
        }
        $offset += $boxSize;
    }

    if ($modified) {
        return (bool) @file_put_contents($filePath, $data);
    }
    return false;
}

$maxBytes = defined('MAX_UPLOAD_BYTES') ? MAX_UPLOAD_BYTES : (100 * 1024 * 1024);
if (lc_upload_request_too_large($maxBytes)) {
    $msg = lc_get_upload_limit_error($maxBytes);
    lc_upload_json(['success' => false, 'message' => $msg, 'error' => $msg, 'code' => 'TOO_LARGE'], 413);
}

if (!isset($_FILES['file'])) {
    lc_upload_json(['success' => false, 'message' => 'No file received. Check PHP post_max_size (' . ini_get('post_max_size') . ').', 'code' => 'NO_FILE'], 400);
}

$uploadErr = (int) ($_FILES['file']['error'] ?? UPLOAD_ERR_NO_FILE);
if (lc_is_upload_error_too_large($uploadErr)) {
    $msg = lc_get_upload_limit_error($maxBytes);
    lc_upload_json(['success' => false, 'message' => $msg, 'error' => $msg, 'code' => 'TOO_LARGE'], 413);
}

if ($uploadErr !== UPLOAD_ERR_OK) {
    lc_upload_json(['success' => false, 'message' => lc_upload_error_message($uploadErr, $maxBytes), 'code' => 'UPLOAD_ERROR_' . $uploadErr], 400);
}

$tmpPath = (string) ($_FILES['file']['tmp_name'] ?? '');
if ($tmpPath === '' || !is_file($tmpPath)) {
    lc_upload_json(['success' => false, 'message' => 'Temporary uploaded file is missing.', 'code' => 'MISSING_TMP'], 400);
}

$fileType = isset($_POST['file_type']) ? (string) $_POST['file_type'] : 'file';
$originalName = isset($_FILES['file']['name']) ? (string) $_FILES['file']['name'] : 'upload.bin';
$displayName = basename(str_replace('\\', '/', $originalName));
if ($displayName === '' || $displayName === '.' || $displayName === '..') {
    $displayName = 'upload.bin';
}
$safeOriginalName = lc_upload_safe_original_name($originalName);
$rawExt = strtolower(pathinfo($safeOriginalName, PATHINFO_EXTENSION));
$normalizedExtension = lc_upload_normalize_extension($safeOriginalName);
$reportedMimeType = isset($_FILES['file']['type']) ? (string) $_FILES['file']['type'] : '';
$detectedMimeType = lc_upload_detect_mime_type($tmpPath, $reportedMimeType);
$mimeType = $detectedMimeType ?: $reportedMimeType;
$cleanMime = strtolower(trim(explode(';', (string) $mimeType)[0]));
if ($cleanMime === '' || $cleanMime === 'application/octet-stream') {
    $byExt = lc_upload_mime_from_extension($rawExt);
    if ($byExt !== null) {
        $cleanMime = $byExt;
    }
}

// Block dangerous executable extensions completely
$dangerousExtensions = ['php', 'php3', 'php4', 'php5', 'php7', 'php8', 'phtml', 'phar', 'shtml', 'asp', 'aspx', 'jsp', 'cgi', 'pl', 'exe', 'msi', 'sh', 'bat', 'cmd', 'vbs', 'ps1', 'htaccess', 'htpasswd'];
if (in_array($rawExt, $dangerousExtensions, true)) {
    lc_upload_json(['success' => false, 'message' => 'Disallowed file extension', 'code' => 'DISALLOWED_EXT'], 400);
}

$subDir = 'files';
switch ($fileType) {
    case 'image':
    case 'personal_avatar':
        $uploadDir = IMAGE_UPLOAD_DIR;
        $uploadUrl = IMAGE_UPLOAD_URL;
        $subDir = 'images';
        $allowedTypes = ['image/jpeg', 'image/png', 'image/gif', 'image/webp'];
        break;
    case 'voice':
    case 'audio':
        $uploadDir = VOICE_UPLOAD_DIR;
        $uploadUrl = VOICE_UPLOAD_URL;
        $subDir = 'voice';
        $allowedTypes = [
            'audio/webm', 'audio/mp3', 'audio/mpeg', 'audio/ogg', 'audio/opus',
            'audio/wav', 'audio/x-wav', 'audio/mp4', 'audio/m4a', 'audio/x-m4a',
            'audio/aac', 'audio/flac', 'audio/x-flac', 'video/webm', 'application/ogg', 'video/mp4',
        ];
        break;
    case 'video_note':
    case 'video':
    case 'gif':
        $uploadDir = FILE_UPLOAD_DIR;
        $uploadUrl = FILE_UPLOAD_URL;
        $subDir = 'files';
        $allowedTypes = ['video/mp4', 'video/x-m4v', 'video/webm', 'video/quicktime', 'video/x-matroska', 'video/ogg', 'video/3gpp', 'application/mp4', 'application/ogg', 'image/gif'];
        break;
    default:
        $fileType = 'file';
        $uploadDir = FILE_UPLOAD_DIR;
        $uploadUrl = FILE_UPLOAD_URL;
        $subDir = 'files';
        $allowedTypes = null;
}

if (!is_dir($uploadDir) && !@mkdir($uploadDir, 0755, true) && !is_dir($uploadDir)) {
    lc_upload_json(['success' => false, 'message' => 'Cannot create upload directory (' . $subDir . '). Check folder permissions.', 'code' => 'DIR_CREATE_FAILED'], 500);
}
if (!is_writable($uploadDir)) {
    lc_upload_json(['success' => false, 'message' => 'Upload directory (' . $subDir . ') is not writable. Set permissions to 755/775.', 'code' => 'DIR_NOT_WRITABLE'], 500);
}

$imgWidth = 0;
$imgHeight = 0;
if ($fileType === 'image' || $fileType === 'personal_avatar') {
    $imageInfo = @getimagesize($tmpPath);
    if (!is_array($imageInfo) || empty($imageInfo['mime'])) {
        lc_upload_json(['success' => false, 'message' => 'Invalid or corrupted image file.', 'code' => 'INVALID_IMAGE'], 400);
    }
    $cleanMime = strtolower(trim((string) $imageInfo['mime']));
    $imgWidth = (int) ($imageInfo[0] ?? 0);
    $imgHeight = (int) ($imageInfo[1] ?? 0);
    if (!in_array($cleanMime, $allowedTypes, true)) {
        lc_upload_json(['success' => false, 'message' => 'Unsupported image format (' . $cleanMime . ').', 'code' => 'UNSUPPORTED_IMAGE'], 400);
    }
    $trueExt = lc_upload_extension_for_mime($cleanMime, $rawExt ?: 'jpg');
    $baseOnly = pathinfo($safeOriginalName, PATHINFO_FILENAME);
    $safeOriginalName = ($baseOnly !== '' ? $baseOnly : 'image') . '.' . $trueExt;
} else {
    $isVoiceAllowed = ($fileType === 'voice' || $fileType === 'audio') && (
        strpos($cleanMime, 'audio/') === 0 ||
        $cleanMime === 'video/webm' ||
        $cleanMime === 'application/ogg' ||
        in_array($rawExt, ['webm', 'ogg', 'opus', 'mp3', 'wav', 'm4a', 'aac', 'flac'], true)
    );
    $isVideoAllowed = ($fileType === 'video' || $fileType === 'video_note' || $fileType === 'gif') && (
        strpos($cleanMime, 'video/') === 0 ||
        $cleanMime === 'application/mp4' ||
        $cleanMime === 'image/gif' ||
        in_array($rawExt, ['mp4', 'm4v', 'webm', 'mov', 'mkv', '3gp', 'gif'], true)
    );
    if ($allowedTypes !== null && !in_array($cleanMime, $allowedTypes, true) && !$isVoiceAllowed && !$isVideoAllowed) {
        lc_upload_json(['success' => false, 'message' => 'Invalid file type (' . $cleanMime . ')', 'code' => 'INVALID_TYPE'], 400);
    }
}

$originalFileSize = (int) ($_FILES['file']['size'] ?? 0);
if ($originalFileSize > $maxBytes) {
    $msg = lc_get_upload_limit_label($maxBytes);
    lc_upload_json(['success' => false, 'message' => $msg, 'error' => $msg, 'code' => 'TOO_LARGE'], 413);
}

$uniquePrefix = time() . '_' . bin2hex(random_bytes(8));
$fileName = $uniquePrefix . '_' . $safeOriginalName;
$realUploadDir = realpath($uploadDir);
if ($realUploadDir === false) {
    lc_upload_json(['success' => false, 'message' => 'Upload directory inaccessible', 'code' => 'DIR_INACCESSIBLE'], 500);
}
$filePath = $realUploadDir . DIRECTORY_SEPARATOR . $fileName;
$normalizedRealUploadDir = rtrim(str_replace(['\\', '/'], DIRECTORY_SEPARATOR, $realUploadDir), DIRECTORY_SEPARATOR);
$normalizedFilePath = str_replace(['\\', '/'], DIRECTORY_SEPARATOR, $filePath);

if (strpos($normalizedFilePath, $normalizedRealUploadDir . DIRECTORY_SEPARATOR) !== 0) {
    lc_upload_json(['success' => false, 'message' => 'Invalid destination path', 'code' => 'INVALID_PATH'], 400);
}

$tempStagingPath = $filePath . '.tmp';
try {
    if ($fileType === 'image' || $fileType === 'personal_avatar') {
        if (!lc_upload_process_image_without_metadata($tmpPath, $tempStagingPath, $cleanMime)) {
            @unlink($tempStagingPath);
            lc_upload_json(['success' => false, 'message' => 'Failed to process image on server.', 'code' => 'IMAGE_PROCESS_FAILED'], 500);
        }
        $afterInfo = @getimagesize($tempStagingPath);
        if (is_array($afterInfo)) {
            $imgWidth = (int) ($afterInfo[0] ?? $imgWidth);
            $imgHeight = (int) ($afterInfo[1] ?? $imgHeight);
        }
    } else {
        if (!move_uploaded_file($tmpPath, $tempStagingPath)) {
            lc_upload_json(['success' => false, 'message' => 'Failed to move uploaded file. Check disk space and folder permissions.', 'code' => 'MOVE_FAILED'], 500);
        }
        if (($fileType === 'video' || $fileType === 'video_note') && $cleanMime === 'video/mp4') {
            @strip_mp4_metadata($tempStagingPath);
        }
    }

    clearstatcache(true, $tempStagingPath);
    $storedSize = is_file($tempStagingPath) ? (int) filesize($tempStagingPath) : $originalFileSize;
    if ($storedSize <= 0 && $originalFileSize > 0) {
        @unlink($tempStagingPath);
        lc_upload_json(['success' => false, 'message' => 'Uploaded file ended up empty on disk.', 'code' => 'EMPTY_FILE'], 500);
    }

    // Server-side at-rest encryption for uploaded files (AES-256-CTR with LENC header)
    $encryptedSuccess = Encryption::encryptFile($tempStagingPath, $filePath);
    if ($encryptedSuccess && is_file($filePath) && filesize($filePath) > 0) {
        @unlink($tempStagingPath);
    } else {
        if (!@rename($tempStagingPath, $filePath)) {
            @unlink($tempStagingPath);
            lc_upload_json(['success' => false, 'message' => 'Failed to finalize uploaded file on disk.', 'code' => 'FINALIZE_FAILED'], 500);
        }
    }

    $fileToken = Encryption::getFileToken($fileName);
    $fileUrl = 'api/file.php?file=' . rawurlencode($subDir . '/' . $fileName) . '&token=' . $fileToken;

    lc_upload_json([
        'success' => true,
        'file_url' => $fileUrl,
        'fileUrl' => $fileUrl,
        'file_token' => $fileToken,
        'raw_url' => $uploadUrl . $fileName,
        'file_name' => $fileName,
        'display_name' => $displayName,
        'file_size' => $storedSize,
        'mime_type' => $cleanMime,
        'width' => $imgWidth,
        'height' => $imgHeight,
    ]);
} catch (Throwable $e) {
    @unlink($tempStagingPath);
    error_log('Upload exception: ' . $e->getMessage());
    lc_upload_json([
        'success' => false,
        'message' => 'Upload failed: ' . $e->getMessage(),
        'code' => 'UPLOAD_EXCEPTION',
    ], 500);
}
