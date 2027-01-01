<?php
if (!defined('LC_WEBA_REQUEST') || !isset($who, $op)) { http_response_code(404); exit; }
$cmd = (string)($input['cmd'] ?? '');
$id = (int)($input['id'] ?? 0);
if ($op === 'stories') {
    $visible = "s.expires_at>NOW() AND (s.author=$who OR EXISTS(SELECT 1 FROM contacts c WHERE c.user_id=s.author AND c.contact_user_id=$who))";
    if ($cmd === 'list') {
        if (isset($_SESSION['lc_story_upload']) && time()-$_SESSION['lc_story_upload']['at']>1800) {
            @unlink($_SESSION['lc_story_upload']['path']);
            unset($_SESSION['lc_story_upload']);
        }
        kq("DELETE FROM lc_stories WHERE expires_at<=NOW() LIMIT 25");
        $items = kq("SELECT s.id,s.author,u.full_name,s.caption,s.mime,OCTET_LENGTH(s.media) AS bytes,UNIX_TIMESTAMP(s.expires_at) AS expires,
            EXISTS(SELECT 1 FROM lc_story_views v WHERE v.story_id=s.id AND v.viewer=$who) AS seen,
            IF(s.author=$who,(SELECT COUNT(*) FROM lc_story_views v WHERE v.story_id=s.id),0) AS views
            FROM lc_stories s JOIN users u ON u.user_id=s.author WHERE $visible
            ORDER BY s.author=$who DESC, seen, s.id DESC")->fetch_all(MYSQLI_ASSOC);
        foreach ($items as &$item) {
            $name = decryptProfileField($item['full_name']);
            $item['full_name'] = $name && !str_starts_with($name,'v2:') ? $name : 'User '.$item['author'];
        }
        unset($item);
        kok(['items'=>$items]);
    }
    if ($cmd === 'post') {
        $file = $_FILES['media'] ?? [];
        requireK(($file['error'] ?? 1) === UPLOAD_ERR_OK && is_uploaded_file($file['tmp_name']), 'Upload failed. Check host file size limits.');
        requireK($file['size'] > 0 && $file['size'] <= 12*1024*1024, 'Maximum size is 12 MB');
        // Only one unfinished upload per session. Keep the random server path off the wire.
        if (isset($_POST['offset'])) {
            requireK(session_status() === PHP_SESSION_ACTIVE, 'Session expired');
            $offset = (int)$_POST['offset'];
            $total = (int)($_POST['total'] ?? 0);
            requireK($total > 0 && $total <= 12582912 && $offset >= 0 && $offset+$file['size'] <= $total);
            $slot = $_SESSION['lc_story_upload'] ?? null;
            if (!$offset) {
                if ($slot) @unlink($slot['path']);
                $path = tempnam(sys_get_temp_dir(), 'lcstory_');
                requireK($path !== false, 'Temporary storage unavailable');
                $slot = ['path'=>$path,'owner'=>$who,'total'=>$total,'at'=>time(),'key'=>bin2hex(random_bytes(16))];
                $_SESSION['lc_story_upload'] = $slot;
            } else {
                requireK($slot && $slot['owner']===$who && $slot['total']===$total && time()-$slot['at']<1800
                    && hash_equals($slot['key'],(string)($_POST['key'] ?? '')), 'Restart upload');
            }
            $path=$slot['path'];
            requireK(is_file($path) && !is_link($path) && filesize($path)===$offset, 'Restart upload');
            requireK(file_put_contents($path, file_get_contents($file['tmp_name']), FILE_APPEND|LOCK_EX)===$file['size'], 'Storage full');
            if ($offset+$file['size']<$total) kok(['key'=>$slot['key']]);
            $file['tmp_name']=$path;
            unset($_SESSION['lc_story_upload']);
            register_shutdown_function(static function() use ($path) { @unlink($path); });
        }
        $mime = (new finfo(FILEINFO_MIME_TYPE))->file($file['tmp_name']);
        requireK(in_array($mime, ['image/jpeg','image/png','image/webp','video/mp4','video/webm'], true), 'Unsupported media');
        if (str_starts_with($mime,'image/')) requireK(getimagesize($file['tmp_name']), 'Invalid picture');
        $caption = trim((string)($_POST['caption'] ?? ''));
        requireK(preg_match('/^.{0,512}$/usD', $caption), 'Caption too long');
        requireK(kq("SELECT COUNT(*) FROM lc_stories WHERE author=? AND expires_at>NOW()", $who)->fetch_row()[0] < 30, 'Too many active stories');
        $st = $conn->prepare("INSERT INTO lc_stories(author,mime,media,caption,expires_at) VALUES(?,?,?,?,DATE_ADD(NOW(), INTERVAL 24 HOUR))");
        $blob = null;
        $st->bind_param('isbs', $who, $mime, $blob, $caption);
        $fp = fopen($file['tmp_name'],'rb');
        while (!feof($fp)) $st->send_long_data(2, fread($fp, 262144));
        fclose($fp);
        $st->execute();
        kok(['id'=>$st->insert_id]);
    }
    if ($cmd === 'delete') {
        kq('DELETE FROM lc_stories WHERE id=? AND author=?', $id, $who);
        kok([]);
    }
    if ($cmd === 'viewers') {
        requireK(kq('SELECT id FROM lc_stories WHERE id=? AND author=? AND expires_at>NOW()', $id, $who)->fetch_row(), 'Unavailable');
        $views=kq('SELECT u.user_id,u.full_name FROM lc_story_views v JOIN users u ON u.user_id=v.viewer WHERE v.story_id=? ORDER BY u.user_id', $id)->fetch_all(MYSQLI_ASSOC);
        foreach ($views as &$view) {
            $name=decryptProfileField($view['full_name']);
            $view['full_name']=$name && !str_starts_with($name,'v2:') ? $name : 'User '.$view['user_id'];
        }
        unset($view);
        kok(['items'=>$views]);
    }
    if ($cmd === 'part') {
        $offset=(int)($input['offset'] ?? 0);
        requireK($offset>=0 && $offset<12582912);
        $part=kq("SELECT author,mime,OCTET_LENGTH(media) AS bytes,SUBSTRING(media,?,524288) AS chunk FROM lc_stories s WHERE s.id=? AND $visible", $offset+1,$id)->fetch_assoc();
        requireK($part && strlen($part['chunk'])>0,'Story expired');
        if ((int)$part['author']!==$who && $offset+strlen($part['chunk'])===(int)$part['bytes']) {
            kq('INSERT IGNORE INTO lc_story_views(story_id,viewer) VALUES(?,?)',$id,$who);
        }
        header('Content-Type: '.$part['mime']);
        header('X-Content-Type-Options: nosniff');
        echo $part['chunk'];
        exit;
    }
    if ($cmd === 'media') {
        $row = kq("SELECT author,mime,media FROM lc_stories s WHERE s.id=? AND $visible", $id)->fetch_assoc();
        requireK($row, 'Story expired');
        if ((int)$row['author'] !== $who) kq('INSERT IGNORE INTO lc_story_views(story_id,viewer) VALUES(?,?)', $id, $who);
        header('Content-Type: '.$row['mime']);
        header('X-Content-Type-Options: nosniff');
        echo $row['media'];
        exit;
    }
    requireK(false);
}

$gid = (int)($input['group'] ?? 0);
$permissions = Chat::getGroupPermissions($gid, $who, $conn);
requireK($permissions);
$admin = in_array($permissions['role'], ['owner','admin'], true) && !empty($permissions['can_change_info']);
if ($cmd === 'toggleForum') {
    requireK($admin);
    kq("UPDATE `groups` SET lc_forum=? WHERE group_id=?", (int)!empty($input['isEnabled']), $gid);
    kok([]);
}
requireK(kq("SELECT lc_forum FROM `groups` WHERE group_id=?", $gid)->fetch_row()[0] ?? false, 'Topics disabled');
$tid = (int)($input['topicId'] ?? 1);
if ($cmd === 'history') {
    $before = (int)($input['before'] ?? 0);
    $limit = max(1,min(150,(int)($input['limit'] ?? 50)));
    $where = "m.group_id=$gid".($tid > 0 ? " AND m.lc_topic_id=$tid" : '').($before > 0 ? " AND m.message_id<$before" : '');
    $rows = [];
    foreach (kVisible($where, $limit) as $r) {
        $r['message_text'] = kText($r);
        unset($r['encrypted_content']);
        $rows[] = $r;
    }
    lc_attach_message_reactions($conn, $rows, $who);
    kok(['messages'=>$rows]);
}
if ($cmd === 'fetchTopics' || $cmd === 'fetchTopicsByIds') {
    $topics = kq("SELECT id,author,title,color,emoji,closed,pinned,UNIX_TIMESTAMP(created_at) AS date FROM lc_topics WHERE group_id=? ORDER BY pinned DESC,id DESC", $gid)->fetch_all(MYSQLI_ASSOC);
    $general = kq("SELECT created_by AS author,UNIX_TIMESTAMP(created_at) AS date FROM `groups` WHERE group_id=?", $gid)->fetch_assoc();
    array_unshift($topics, $general + ['id'=>1,'title'=>'General','color'=>7322096]);
    $messages = [];
    $last = [];
    foreach (kVisible("m.group_id=$gid", 1, 'topicLast') as $r) $last[$r['lc_topic_id']] = (int)$r['last_id'];
    if ($last) {
        foreach (kVisible("m.group_id=$gid AND m.message_id IN (".implode(',', $last).")",count($last)) as $r) {
            $r['message_text'] = kText($r);
            unset($r['encrypted_content']);
            $messages[] = $r;
        }
    }
    lc_attach_message_reactions($conn, $messages, $who);
    kok(['topics'=>$topics, 'messages'=>$messages]);
}
if ($cmd === 'createTopic') {
    requireK($admin || !empty($permissions['can_send_messages']));
    $title = trim((string)($input['title'] ?? ''));
    requireK(preg_match('/^.{1,128}$/uD',$title),'Invalid title');
    kq('INSERT INTO lc_topics(group_id,author,title,color,emoji) VALUES(?,?,?,?,?)',$gid,$who,$title,(int)($input['iconColor'] ?? 7322096),$input['iconEmojiId'] ?? null);
    kok(['id'=>(int)$conn->insert_id]);
}
$topic = kq('SELECT * FROM lc_topics WHERE group_id=? AND id=?',$gid,$tid)->fetch_assoc();
requireK($topic && ($admin || (int)$topic['author'] === $who));
if ($cmd === 'editTopic') {
    $title = trim((string)($input['title'] ?? $topic['title']));
    requireK(preg_match('/^.{1,128}$/uD',$title),'Invalid title');
    kq('UPDATE lc_topics SET title=?,emoji=?,closed=? WHERE id=?',$title,$input['iconEmojiId'] ?? $topic['emoji'],(int)($input['isClosed'] ?? $topic['closed']),$tid);
} elseif ($cmd === 'togglePinnedTopic') {
    requireK($admin);
    kq('UPDATE lc_topics SET pinned=? WHERE id=?',(int)!empty($input['isPinned']),$tid);
} elseif ($cmd === 'deleteTopic') {
    requireK($admin);
    $inTx = true;
    $conn->begin_transaction();
    kq('UPDATE messages SET is_deleted=1 WHERE group_id=? AND lc_topic_id=?',$gid,$tid);
    kq('DELETE FROM lc_topics WHERE group_id=? AND id=?',$gid,$tid);
    $conn->commit();
} else requireK(false);
kok([]);
