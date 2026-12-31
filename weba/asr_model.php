<?php
// Serves two quantized TinyASR language packs + TinyLID / Silero VAD / TinyPar helper models
// from our own server (TelegramMessenger/TinyASR, Apache-2.0).
// Pre-bundled models live in weba/speech-models/. Missing files are cached lazily in
// uploads/speech-models/ on first download (if outbound HTTPS is enabled on the host), or can be
// uploaded manually to weba/speech-models/.
// Output compression is disabled explicitly so speech.worker.ts receives exact raw .gz bytes.

@ini_set('zlib.output_compression', '0');
if (function_exists('apache_setenv')) {
    @apache_setenv('no-gzip', '1');
}

require_once __DIR__ . '/../includes/config.php';
require_once __DIR__ . '/../includes/functions.php';
require_once __DIR__ . '/../includes/auth.php';

if (!Auth::isLoggedIn()) {
    http_response_code(401);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode(['success' => false, 'message' => 'Not authenticated']);
    exit;
}

$base = 'https://huggingface.co/TelegramMessenger/TinyASR/resolve/main/models/';
$modelFiles = [
    'silero_vad.onnx.gz', 'tinylid.bin.gz', 'tinypar.tpar.gz',
    'en-fa.tzf.gz', 'tr-az.tzf.gz',
];

$model = (string) ($_GET['model'] ?? '');
if (!in_array($model, $modelFiles, true)) {
    http_response_code(404);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode(['success' => false, 'message' => 'Unknown speech model']);
    exit;
}

$bundledPath = __DIR__ . '/speech-models/' . $model;
$cacheDir = __DIR__ . '/../uploads/speech-models';
$cachePath = $cacheDir . '/' . $model;

$isValidGzipFile = static function (string $path): bool {
    if (!is_file($path) || filesize($path) < 1024) {
        return false;
    }
    $fh = @fopen($path, 'rb');
    if (!$fh) {
        return false;
    }
    $magic = fread($fh, 2);
    fclose($fh);
    return $magic === "\x1F\x8B";
};

$servePath = $isValidGzipFile($bundledPath)
    ? $bundledPath
    : ($isValidGzipFile($cachePath) ? $cachePath : null);

if ($servePath === null) {
    if (is_file($cachePath)) {
        @unlink($cachePath);
    }
    if (!is_dir($cacheDir) && !@mkdir($cacheDir, 0755, true) && !is_dir($cacheDir)) {
        http_response_code(503);
        header('Content-Type: application/json; charset=utf-8');
        echo json_encode(['success' => false, 'message' => 'Speech model directory is not writable']);
        exit;
    }

    @set_time_limit(300);
    $tmpPath = $cachePath . '.part.' . getmypid() . '.' . mt_rand(1000, 9999);
    $sourceUrl = $base . $model;
    $ok = false;

    if (function_exists('curl_init')) {
        $fp = @fopen($tmpPath, 'wb');
        if ($fp) {
            $ch = curl_init($sourceUrl);
            curl_setopt_array($ch, [
                CURLOPT_FILE => $fp,
                CURLOPT_FOLLOWLOCATION => true,
                CURLOPT_MAXREDIRS => 8,
                CURLOPT_CONNECTTIMEOUT => 15,
                CURLOPT_TIMEOUT => 240,
                CURLOPT_SSL_VERIFYPEER => true,
                CURLOPT_USERAGENT => 'LiquidChat-TinyASR/1.0',
            ]);
            $res = curl_exec($ch);
            $code = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
            curl_close($ch);
            fclose($fp);
            $ok = ($res === true && $code >= 200 && $code < 300 && $isValidGzipFile($tmpPath));
        }
    } else {
        $ctx = stream_context_create([
            'http' => [
                'timeout' => 240,
                'follow_location' => 1,
                'user_agent' => 'LiquidChat-TinyASR/1.0',
            ],
        ]);
        $in = @fopen($sourceUrl, 'rb', false, $ctx);
        $out = $in ? @fopen($tmpPath, 'wb') : false;
        if ($in && $out) {
            $copied = stream_copy_to_stream($in, $out);
            fclose($in);
            fclose($out);
            $ok = ($copied !== false && $isValidGzipFile($tmpPath));
        } else {
            if ($in) fclose($in);
            if ($out) fclose($out);
        }
    }

    if (!$ok) {
        @unlink($tmpPath);
        http_response_code(502);
        header('Content-Type: application/json; charset=utf-8');
        echo json_encode([
            'success' => false,
            'message' => 'Could not fetch speech model ' . $model . '. Upload it manually to weba/speech-models/.',
        ]);
        exit;
    }

    if (!@rename($tmpPath, $cachePath)) {
        @copy($tmpPath, $cachePath);
        @unlink($tmpPath);
    }
    $servePath = $isValidGzipFile($cachePath) ? $cachePath : null;
    if ($servePath === null) {
        http_response_code(500);
        header('Content-Type: application/json; charset=utf-8');
        echo json_encode(['success' => false, 'message' => 'Failed to save speech model cache']);
        exit;
    }
}

while (ob_get_level() > 0) {
    @ob_end_clean();
}

$size = (int) filesize($servePath);
header('Content-Type: application/octet-stream');
header('Content-Length: ' . $size);
header('Accept-Ranges: bytes');
header('Cache-Control: private, no-transform, max-age=604800');
header('X-Content-Type-Options: nosniff');
header('X-Accel-Buffering: no');
header_remove('Content-Encoding');

$fp = @fopen($servePath, 'rb');
if (!$fp) {
    http_response_code(500);
    exit;
}
while (!feof($fp)) {
    echo fread($fp, 65536);
    if (function_exists('flush')) {
        @flush();
    }
}
fclose($fp);
exit;
