<?php
$file = $_GET['file'] ?? '';
if (!is_string($file) || !preg_match('~^(stickers|status-emojis|animated-emojis|telemoji)/[a-zA-Z0-9_-]+\.tgs$~D', $file)
    || !is_file(__DIR__.'/'.$file)) { http_response_code(404); exit; }
header('Content-Type: application/octet-stream');
header('Cache-Control: public, max-age=604800, no-transform');
header('X-Content-Type-Options: nosniff');
readfile(__DIR__.'/'.$file);
