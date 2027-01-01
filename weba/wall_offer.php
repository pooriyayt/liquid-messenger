<?php
// Authenticated via bridge.php. One pending invitation per direction, never a public upload.
if (!defined('LC_WEBA_REQUEST') || !isset($input, $who)) { http_response_code(404); exit; }
$peer = (int)($input['peer'] ?? 0);
requireK($peer > 0 && $peer !== $who);
$cmd = $input['cmd'] ?? '';
$mine = "offer:$peer";
$theirs = "offer:$who";
if ($cmd === 'cancel') {
    kq("DELETE FROM lc_chat_wallpapers WHERE user_id=? AND chat_key=?", $who, $mine);
    kok([]);
}
if ($cmd === 'send') {
    requireK(kVisible("m.group_id IS NULL AND COALESCE(m.channel_id,0)=0 AND
        ((m.sender_id=$who AND m.receiver_id=$peer) OR (m.sender_id=$peer AND m.receiver_id=$who))",1,'ids')->num_rows,
        'Send a message first');
    $image = $input['image'] ?? '';
    requireK(is_string($image) && strlen($image) < 1100000);
    $bytes = base64_decode($image,true);
    $info = $bytes ? @getimagesizefromstring($bytes) : false;
    requireK($info && $info['mime']==='image/jpeg' && max($info[0],$info[1])<=1600);
    $blur = max(0,min(32,(int)($input['blur']??0)));
    $token = bin2hex(random_bytes(16));
    kq("INSERT INTO lc_chat_wallpapers(user_id,chat_key,slug,intensity,settings_json)
        VALUES(?,?,?,?,?) ON DUPLICATE KEY UPDATE slug=VALUES(slug), intensity=VALUES(intensity),
        settings_json=VALUES(settings_json),updated_at=NOW()", $who,$mine,$token,$blur,$image);
    kok(['version'=>$token]);
}
$version = (string)($input['version'] ?? '');
requireK(preg_match('/^[a-f0-9]{32}$/D',$version));
if ($cmd === 'dismiss') {
    kq("DELETE FROM lc_chat_wallpapers WHERE user_id=? AND chat_key=? AND slug=?", $peer,$theirs,$version);
    kok([]);
}
requireK($cmd === 'preview');
$row=kq("SELECT settings_json,intensity FROM lc_chat_wallpapers WHERE user_id=? AND chat_key=? AND slug=?",
    $peer,$theirs,$version)->fetch_assoc();
requireK($row && preg_match('~^[A-Za-z0-9+/]+=*$~D',$row['settings_json']), 'Offer expired');
kok(['image'=>$row['settings_json'],'blur'=>min(32,max(0,(int)$row['intensity']))]);
