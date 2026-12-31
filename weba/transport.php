<?php
// Loaded by the authenticated Web A bridge only. Files travel separately over TLS.
function lc_decode_transport_packet(string $encoded): string|false {
    $clean = strtr(trim($encoded), '-_', '+/');
    $pad = strlen($clean) % 4;
    if ($pad !== 0) {
        $clean .= str_repeat('=', 4 - $pad);
    }
    return base64_decode($clean, true);
}

function lc_encode_transport_packet(string $binary): string {
    return rtrim(strtr(base64_encode($binary), '+/', '-_'), '=');
}

function lc_open_transport(): void {
    // Keep encrypted transport clean even behind LiteSpeed/Apache/Cloudflare compression.
    @ini_set('display_errors', '0');

    try {
        if ($_SERVER['REQUEST_METHOD'] !== 'POST' || !isset($_SESSION['lc_box_pair'])
            || !function_exists('sodium_crypto_box_open')) {
            throw new RuntimeException();
        }
        if (isset($_POST['lc_packet_b64']) && is_string($_POST['lc_packet_b64'])) {
            $packet = lc_decode_transport_packet($_POST['lc_packet_b64']);
        } elseif (isset($_POST['lc_packet']) && is_string($_POST['lc_packet'])) {
            $packet = lc_decode_transport_packet($_POST['lc_packet']);
        } elseif (isset($_FILES['lc_packet'])) {
            $file = $_FILES['lc_packet'];
            if ($file['error'] !== UPLOAD_ERR_OK || !is_uploaded_file($file['tmp_name'])) {
                throw new RuntimeException();
            }
            $packet = file_get_contents($file['tmp_name']);
            unset($_FILES['lc_packet']);
        } else {
            $raw = file_get_contents('php://input');
            if (is_string($raw) && str_starts_with($raw, '{')) {
                $envelope = json_decode($raw, true);
                $packet = is_array($envelope) && isset($envelope['lc_packet']) && is_string($envelope['lc_packet'])
                    ? lc_decode_transport_packet($envelope['lc_packet'])
                    : false;
            } else {
                $packet = $raw;
            }
        }
        if (!$packet || strlen($packet) < 72 || $packet[32] !== "\0") throw new RuntimeException();
        $client = substr($packet, 0, 32);
        $pair = sodium_crypto_box_keypair_from_secretkey_and_publickey(
            sodium_crypto_box_secretkey($_SESSION['lc_box_pair']), $client
        );
        $message = sodium_crypto_box_open(substr($packet, 56), substr($packet, 32, 24), $pair);
        if ($message === false) throw new RuntimeException();
        $request = json_decode($message, true, 512, JSON_THROW_ON_ERROR);
        $now = time();
        if (($request['version'] ?? null) !== 1
            || !hash_equals($_SESSION['lc_dialog_csrf'], $request['token'] ?? '')
            || $request['user'] !== (int) $_SERVER['HTTP_X_LIQUID_ACCOUNT']
            || !is_int($request['time']) || abs($now - $request['time']) > 180
            || !in_array($request['method'], ['GET', 'POST'], true)
            || !is_array($request['params']) || !is_string($request['params']['action'] ?? null)
            || !is_array($request['fields'])) throw new RuntimeException();

        // One use per ephemeral key, including concurrent tabs sharing the session.
        $seen = array_filter($_SESSION['lc_box_seen'] ?? [], static fn($end) => $end >= $now);
        $id = bin2hex($client);
        if (isset($seen[$id]) || count($seen) >= 8192) throw new RuntimeException();
        $seen[$id] = $request['time'] + 180;
        $_SESSION['lc_box_seen'] = $seen;

        $_GET = $request['params'];
        $_POST = $request['fields'];
        $_REQUEST = $_POST + $_GET;
        $_SERVER['REQUEST_METHOD'] = $request['method'];
        define('LC_TRANSPORT_BODY', isset($request['body'])
            ? json_encode($request['body'], JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES) : '');
    } catch (Throwable $error) {
        http_response_code(400);
        exit;
    }

    header('Content-Type: application/json; charset=utf-8');
    header('X-Content-Type-Options: nosniff');
    header('Cache-Control: private, no-store');

    // Wrap encrypted bytes as base64url JSON so proxies/compression (gzip/brotli) never corrupt responses.
    // Do not allow downstream handlers to flush plaintext or disable the wrapper.
    ob_start(static function ($output) use ($pair) {
        try {
            $nonce = "\x01" . random_bytes(23);
            $packet = $nonce . sodium_crypto_box($output, $nonce, $pair);
            $json = json_encode(['lc_packet' => lc_encode_transport_packet($packet)], JSON_UNESCAPED_SLASHES);
            return $json === false ? '' : $json;
        } catch (Throwable $error) {
            return '';
        }
    }, 0, 0);
}
