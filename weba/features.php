<?php
if (!isset($u, $conn, $action) || realpath($_SERVER['SCRIPT_FILENAME']) === __FILE__) {
    http_response_code(404);
    exit;
}
require_once __DIR__ . '/../includes/functions.php';
require_once __DIR__ . '/../includes/chat_functions.php';
header('Content-Type: application/json; charset=utf-8');
mysqli_report(MYSQLI_REPORT_ERROR | MYSQLI_REPORT_STRICT);
$who = (int) $u['user_id'];
$decodedBody = [];
if (defined('LC_TRANSPORT_BODY') && LC_TRANSPORT_BODY !== '') {
    $decodedBody = json_decode(LC_TRANSPORT_BODY, true);
} else {
    $rawBody = file_get_contents('php://input');
    $decodedBody = is_string($rawBody) && $rawBody !== '' ? json_decode($rawBody, true) : [];
}
if (!is_array($decodedBody)) {
    $decodedBody = [];
}
$input = $decodedBody ?: (is_array($_POST) ? $_POST : []);
if (!is_array($input)) {
    $input = [];
}

function kq($sql, ...$params) {
    global $conn;
    $s = $conn->prepare($sql);
    if ($params) $s->bind_param(str_repeat('s', count($params)), ...$params);
    $s->execute();
    return $s->get_result();
}
function kok($data) {
    global $conn, $inTx;
    if (!empty($inTx)) { $inTx = false; }
    echo json_encode(['success' => true] + $data, JSON_INVALID_UTF8_SUBSTITUTE);
    exit;
}
function requireK($condition, $error = 'Not permitted') {
    if (!$condition) throw new DomainException($error);
}
function kVisible($where, $limit = 100, $mode = 'full') {
    global $who;
    // Callers only pass fixed expressions with integer-cast IDs.
    $fields = "m.message_id,m.lc_topic_id,m.group_id,m.channel_id,m.receiver_id,m.sender_id,m.message_type,m.file_url,
        m.message_text,m.encrypted_content,m.created_at,UNIX_TIMESTAMP(m.created_at) AS created_at_unix,m.reply_to_id,m.edited_at,
        IF(m.sender_id=$who,m.receiver_id,m.sender_id) AS user_id,
        COALESCE(g.content_protection,c.content_protection,0) AS protected";
    $tail = "ORDER BY m.message_id DESC LIMIT $limit";
    if ($mode === 'newer') $tail = "ORDER BY m.message_id ASC LIMIT $limit";
    if ($mode === 'counts') {
        $fields = 'm.message_type,COUNT(*) AS total';
        $tail = 'GROUP BY m.message_type';
    }
    if ($mode === 'ids') $fields = 'm.message_id';
    if ($mode === 'topicLast') {
        $fields = 'm.lc_topic_id, MAX(m.message_id) AS last_id';
        $tail = 'GROUP BY m.lc_topic_id';
    }
    $joins = '';
    if ($mode === 'sources' || $mode === 'savedRows') {
        $joins = "LEFT JOIN lc_saved_sources ss ON ss.message_id=m.message_id AND ss.owner_id=$who";
        if ($mode === 'sources') {
            $fields = "COALESCE(ss.source_key,'self') AS source_key, MAX(m.message_id) AS latest, COUNT(*) AS total,
                MAX(ss.source_title) AS title";
            $tail = "GROUP BY COALESCE(ss.source_key,'self') ORDER BY latest DESC";
        }
    }
    return kq("SELECT $fields FROM messages m $joins
        LEFT JOIN `groups` g ON g.group_id=m.group_id
        LEFT JOIN channels c ON c.channel_id=m.channel_id
        WHERE ($where) AND m.is_deleted=0 AND (m.expires_at IS NULL OR m.expires_at>NOW())
        AND ((m.group_id IS NULL AND COALESCE(m.channel_id,0)=0 AND $who IN (m.sender_id,m.receiver_id))
        OR EXISTS(SELECT 1 FROM group_members gm WHERE gm.group_id=m.group_id AND gm.user_id=$who)
        OR EXISTS(SELECT 1 FROM channel_members cm WHERE cm.channel_id=m.channel_id AND cm.user_id=$who))
        AND NOT EXISTS(SELECT 1 FROM message_deletes d WHERE d.message_id=m.message_id AND d.user_id=$who)
        AND NOT EXISTS(SELECT 1 FROM chat_clears cc WHERE cc.user_id=$who AND cc.cleared_at>=m.created_at
        AND cc.chat_type=CASE WHEN m.group_id THEN 'group' WHEN m.channel_id THEN 'channel' WHEN m.receiver_id=m.sender_id THEN 'saved' ELSE 'direct' END
        AND cc.chat_id=COALESCE(m.group_id,NULLIF(m.channel_id,0),IF(m.sender_id=$who,m.receiver_id,m.sender_id)))
        $tail");
}
function kText($r) {
    return !empty($r['encrypted_content']) ? unwrapCiphertext($r['encrypted_content']) : ($r['message_text'] ?? '');
}
function kNormalizeUsername($raw): ?string {
    $u = ltrim(trim((string) $raw), '@');
    if ($u === '') return null;
    if (!preg_match('/^[a-zA-Z0-9_]{4,32}$/', $u)) {
        throw new DomainException('Username must be 4-32 letters, numbers or underscores');
    }
    return $u;
}
function kUsernameAvailable(string $uname, string $kind = '', int $excludeId = 0): bool {
    $userHit = kq("SELECT 1 FROM users WHERE LOWER(username)=LOWER(?) AND user_id<>? LIMIT 1", $uname, $kind === 'user' ? $excludeId : 0)->num_rows > 0;
    if ($userHit) return false;
    $gSql = "SELECT 1 FROM `groups` WHERE LOWER(group_username)=LOWER(?)" . ($kind === 'group' && $excludeId ? " AND group_id<>$excludeId" : '') . " LIMIT 1";
    if (kq($gSql, $uname)->num_rows > 0) return false;
    $cSql = "SELECT 1 FROM channels WHERE LOWER(channel_username)=LOWER(?)" . ($kind === 'channel' && $excludeId ? " AND channel_id<>$excludeId" : '') . " LIMIT 1";
    if (kq($cSql, $uname)->num_rows > 0) return false;
    return true;
}

try {
    if (($action === 'forward' && (int)($input['recipientId'] ?? 0) === $who)
        || ($action === 'find' && !empty($input['savedSources']))) {
        if (!kq("SELECT 1 FROM information_schema.tables WHERE table_schema=DATABASE() AND table_name='lc_saved_sources'")->num_rows) {
            $conn->query("CREATE TABLE IF NOT EXISTS lc_saved_sources (
                message_id BIGINT UNSIGNED PRIMARY KEY, owner_id BIGINT UNSIGNED NOT NULL,
                source_key VARCHAR(40) NOT NULL, source_title VARCHAR(255) NOT NULL,
                INDEX owner_source(owner_id,source_key)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
        }
    }
    $mid = (int) ($input['mid'] ?? 0);
    if ($action === 'forward') {
        $source = kVisible("m.message_id=$mid")->fetch_assoc();
        requireK($source && !$source['protected'], 'Forwarding unavailable');
        $lcForward = ['messageType' => $source['message_type'], 'messageText' => kText($source), 'fileUrl' => $source['file_url']];
        foreach (['recipientId', 'channelId', 'groupId'] as $key) {
            if ((int) ($input[$key] ?? 0) > 0) {
                $lcForward[$key] = (int) $input[$key];
                break;
            }
        }
        requireK(count($lcForward) === 4);
        if (($lcForward['recipientId'] ?? 0) === $who) {
            if ($source['channel_id']) {
                $lcSourceKey = 'c'.(int)$source['channel_id'];
                $lcSourceTitle = kq('SELECT channel_name FROM channels WHERE channel_id=?', $source['channel_id'])->fetch_row()[0] ?? 'Channel';
            } elseif ($source['group_id']) {
                $lcSourceKey = 'g'.(int)$source['group_id'];
                $lcSourceTitle = kq('SELECT group_name FROM `groups` WHERE group_id=?', $source['group_id'])->fetch_row()[0] ?? 'Group';
            } elseif ((int)$source['user_id'] !== $who) {
                $lcSourceKey = 'u'.(int)$source['user_id'];
                $lcSourceTitle = kq('SELECT full_name FROM users WHERE user_id=?', $source['user_id'])->fetch_row()[0] ?? 'Chat';
            }
        }
        if (!empty($input['dropCaption']) && $source['message_type'] !== 'text') {
            $meta = json_decode($lcForward['messageText'], true);
            if (is_array($meta)) {
                unset($meta['caption']);
                $lcForward['messageText'] = json_encode($meta, JSON_UNESCAPED_UNICODE);
            }
        }
        $_GET['action'] = 'send_message';
        return;
    }

    if ($action === 'find') {
        $before = (int) ($input['before'] ?? 0);
        $where = $before > 0 ? "m.message_id<$before" : "1";
        if (!empty($input['savedSources'])) {
            $where .= " AND m.group_id IS NULL AND COALESCE(m.channel_id,0)=0 AND m.sender_id=$who AND m.receiver_id=$who";
            $key = (string)($input['source'] ?? '');
            $items = [];
            if ($key === '') {
                foreach (kVisible($where, 0, 'sources') as $r) {
                    $items[] = ['id'=>(int)$r['latest'], 'key'=>$r['source_key'], 'title'=>$r['title'] ?: 'Saved Messages', 'count'=>(int)$r['total']];
                }
            } else {
                requireK(preg_match('/^(self|[ugc][0-9]+)$/D', $key));
                $where .= " AND COALESCE(ss.source_key,'self')='$key'";
                foreach (kVisible($where, 100, 'savedRows') as $r) {
                    $text = kText($r);
                    $meta = json_decode($text, true);
                    $label = $r['message_type'] === 'text' ? ($meta['text'] ?? $text) : ($meta['title'] ?? $meta['name'] ?? $meta['caption'] ?? '');
                    $items[] = ['id'=>(int)$r['message_id'], 'title'=>is_string($label) && $label !== '' ? $label : ucfirst($r['message_type'])];
                }
            }
            kok(['items'=>$items]);
        }
        $needle = trim((string) ($input['q'] ?? ''));
        $limit = max(1, min(100, (int) ($input['limit'] ?? 40)));
        $id = (int) ($input['id'] ?? 0);
        if ($id) {
            $where .= match ($input['kind'] ?? '') {
                'channel' => " AND m.channel_id=$id",
                'group' => " AND m.group_id=$id",
                default => " AND m.group_id IS NULL AND COALESCE(m.channel_id,0)=0 AND ((m.receiver_id=$id AND m.sender_id=$who) OR (m.sender_id=$id AND m.receiver_id=$who))"
            };
        }
        $from = (int) ($input['sender'] ?? 0);
        if ($from) $where .= " AND m.sender_id=$from";
        foreach (['min' => '>=', 'max' => '<='] as $field => $op) {
            if (($ts = (int) ($input[$field] ?? 0)) > 0) $where .= " AND m.created_at $op FROM_UNIXTIME($ts)";
        }
        if ($id && ($anchor = (int) ($input['anchor'] ?? 0)) > 0) {
            $after = min($limit, max(1, (int) ($input['after'] ?? 1)));
            $newer = kVisible("$where AND m.message_id>=$anchor", $after, 'newer')->fetch_all(MYSQLI_ASSOC);
            $older = kVisible("$where AND m.message_id<$anchor", $limit - $after)->fetch_all(MYSQLI_ASSOC);
            $messages = [];
            foreach (array_merge(array_reverse($newer), $older) as $r) {
                $r['message_text'] = kText($r);
                unset($r['encrypted_content']);
                $messages[] = $r;
            }
            $total = 0;
            foreach (kVisible($where, 0, 'counts') as $r) $total += (int) $r['total'];
            lc_attach_message_reactions($conn, $messages, $who);
            kok(['messages' => $messages, 'total' => $total, 'server_time' => time()]);
        }
        if (!empty($input['counts'])) {
            $counts = [];
            foreach (kVisible($where, 0, 'counts') as $r) $counts[$r['message_type']] = (int) $r['total'];
            kok(['counts' => $counts]);
        }
        $type = $input['filter'] ?? '';
        $types = [
            'Poll' => "'poll'",
            'Music' => "'audio'",
            'Voice' => "'voice'",
            'Photos' => "'image'",
            'Video' => "'video'",
            'PhotoVideo' => "'image','video'",
            'Document' => "'file'",
            'Gif' => "'gif'",
            'RoundVoice' => "'voice','video_note'",
            'RoundVideo' => "'video_note'"
        ];
        if (isset($types[$type])) $where .= " AND m.message_type IN (" . $types[$type] . ")";
        $rs = kVisible($where, 400);
        $messages = [];
        $next = 0;
        while ($r = $rs->fetch_assoc()) {
            $next = (int) $r['message_id'];
            $text = kText($r);
            unset($r['encrypted_content']);
            $meta = $r['message_type'] === 'text' ? null : json_decode($text, true);
            $hay = $meta ? implode(' ', array_filter([$meta['caption'] ?? '', $meta['name'] ?? '', $meta['title'] ?? '', $meta['artist'] ?? ''], 'is_string')) : $text;
            if ($needle !== '' && stripos(strtr($hay, ['ي' => 'ی', 'ك' => 'ک']), strtr($needle, ['ي' => 'ی', 'ك' => 'ک'])) === false) continue;
            if ($type === 'Url' && !preg_match('~https?://~i', $hay)) continue;
            $r['message_text'] = $text;
            $messages[] = $r;
            if (count($messages) >= $limit) break;
        }
        lc_attach_message_reactions($conn, $messages, $who);
        kok(['messages' => $messages, 'next' => ($rs->num_rows === 400 || count($messages) === $limit) ? $next : 0]);
    }

    if ($action === 'emotes') {
        $ids = array_slice(array_unique(array_filter(array_map('intval', $input['ids'] ?? []))), 0, 100);
        if ($mid) {
            $requested = $input['emojis'] ?? [$input['emoji'] ?? ''];
            requireK(is_array($requested) && count($requested) <= 3, 'Maximum three reactions');
            $wanted = [];
            foreach ($requested as $emoji) {
                requireK(is_string($emoji) && mb_strlen($emoji) <= 8 &&
                    preg_match('/^[\x{1F000}-\x{1FAFF}\x{2600}-\x{27BF}][\x{FE0F}\x{1F3FB}-\x{1F3FF}]?(?:\x{200D}[\x{1F000}-\x{1FAFF}\x{2600}-\x{27BF}]\x{FE0F}?)*$/uD', $emoji), 'Invalid emoji');
                $wanted[str_replace("\u{FE0F}", '', $emoji)] = $emoji;
            }
            requireK(kVisible("m.message_id=$mid", 1, 'ids')->num_rows);
            // Unicode CI collations can give different emoji the same unique key.
            try {
                ensureReactionSchema($conn);
            } catch (Throwable $_) {
                // Saving the reaction must not depend on ALTER privileges.
            }
            static $reactionColChecked = false;
            if (!$reactionColChecked) {
                $reactionColChecked = true;
                try {
                    $colRes = $conn->query("SHOW FULL COLUMNS FROM message_reactions LIKE 'reaction'");
                    $col = $colRes ? $colRes->fetch_assoc() : null;
                    if ($col && ($col['Collation'] ?? '') !== 'utf8mb4_bin') {
                        $conn->query("ALTER TABLE message_reactions MODIFY reaction VARCHAR(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL");
                    }
                } catch (Throwable $_) {
                    // Continue safely on hosts with restricted ALTER privileges.
                }
            }
            $conn->begin_transaction();
            $inTx = true;
            $target = kq("SELECT sender_id,receiver_id,group_id,channel_id FROM messages WHERE message_id=? FOR UPDATE", $mid)->fetch_assoc();
            requireK($target && kVisible("m.message_id=$mid", 1, 'ids')->num_rows);
            $old = array_column(kq("SELECT reaction FROM message_reactions WHERE message_id=? AND user_id=? ORDER BY reaction_id", $mid, $who)->fetch_all(MYSQLI_ASSOC), 'reaction');
            if (!isset($input['emojis'])) {
                $canonical = array_map(fn($v) => str_replace("\u{FE0F}", '', $v), $old);
                $index = array_search(array_key_first($wanted), $canonical, true);
                $wanted = $old;
                if ($index !== false) unset($wanted[$index]);
                else $wanted[] = $emoji;
                $wanted = array_slice($wanted, -3);
            }
            $wanted = array_values($wanted);
            $reactionChanged = $old !== $wanted;
            if ($reactionChanged) {
                kq("DELETE FROM message_reactions WHERE message_id=? AND user_id=?", $mid, $who);
                foreach ($wanted as $value) {
                    kq("INSERT INTO message_reactions(message_id,user_id,reaction) VALUES(?,?,?)", $mid, $who, $value);
                }
                kq("UPDATE messages SET updated_at=NOW() WHERE message_id=?", $mid);
            }
            $conn->commit();
            $inTx = false;
            if ($reactionChanged) {
                try {
                    if ($target['group_id'] || $target['channel_id']) {
                        $field = $target['group_id'] ? 'group_id' : 'channel_id';
                        $table = $target['group_id'] ? 'group_members' : 'channel_members';
                        $room = (int)$target[$field];
                        $event = ['message_id'=>$mid, 'sender_id'=>$who, $field=>$room];
                        kq("INSERT INTO events (user_id,conversation_id,type,payload_json,created_at)
                            SELECT user_id,?, 'reaction',?,NOW() FROM $table WHERE $field=? AND user_id<>?",
                            $room, json_encode($event), $room, $who);
                    } else {
                        $peer = (int)($target['sender_id'] == $who ? $target['receiver_id'] : $target['sender_id']);
                        if ($peer && $peer !== $who) {
                            $peerRows = [];
                            $peerRs = kq("SELECT BINARY reaction AS emoji, COUNT(*) AS n, MAX(user_id=$peer) AS mine, MIN(IF(user_id=$peer,reaction_id,NULL)) AS chosen FROM message_reactions WHERE message_id=? GROUP BY BINARY reaction", $mid);
                            while ($row = $peerRs->fetch_assoc()) $peerRows[] = $row;
                            lc_record_event($peer, $who, 'reaction', [
                                'message_id' => $mid,
                                'sender_id' => $who,
                                'receiver_id' => $peer,
                                'reactions' => $peerRows,
                            ], $conn);
                        }
                    }
                } catch (Throwable $_) {
                    // Keep the saved reaction even if live notify fails.
                }
            }
            $ids = [$mid];
        }
        $offer = null;
        $peer = (int)($input['peer'] ?? 0);
        if ($peer > 0 && $peer !== $who) {
            try {
                $offer = kq("SELECT w.slug AS version, u.full_name AS name FROM lc_chat_wallpapers w
                    JOIN users u ON u.user_id=w.user_id WHERE w.user_id=? AND w.chat_key=? AND CHAR_LENGTH(w.slug)=32",
                    $peer, "offer:$who")->fetch_assoc();
                if ($offer && isset($offer['name'])) {
                    $offer['name'] = (string) (decryptProfileField($offer['name']) ?: $offer['name']);
                }
            } catch (Throwable $_) {
                $offer = null;
            }
        }
        if (!$ids) kok(['sets' => [], 'offer'=>$offer]);
        $visible = kVisible('m.message_id IN (' . implode(',', $ids) . ')', 100, 'ids');
        $sets = [];
        while ($r = $visible->fetch_assoc()) $sets[$r['message_id']] = [];
        if ($sets) {
            $rs = kq("SELECT message_id,BINARY reaction AS emoji,COUNT(*) AS n,MAX(user_id=$who) AS mine,MIN(IF(user_id=$who,reaction_id,NULL)) AS chosen FROM message_reactions WHERE message_id IN (" . implode(',', array_keys($sets)) . ") GROUP BY message_id,BINARY reaction");
            while ($r = $rs->fetch_assoc()) $sets[$r['message_id']][] = $r;
        }
        $receipts = [];
        $peer = (int)($input['peer'] ?? 0);
        if ($peer > 0 && $peer !== $who && $sets) {
            $rows = kq("SELECT message_id, UNIX_TIMESTAMP(read_at) AS stamp FROM messages
                WHERE sender_id=? AND receiver_id=? AND group_id IS NULL AND COALESCE(channel_id,0)=0
                AND read_at IS NOT NULL AND message_id IN (" . implode(',', array_keys($sets)) . ")", $who, $peer);
            while ($row=$rows->fetch_assoc()) $receipts[$row['message_id']]=(int)$row['stamp'];
        }
        kok(['sets' => $sets, 'receipts' => $receipts, 'offer'=>$offer]);
    }

    requireK($action === 'manage');
    $op = (string) ($input['op'] ?? 'list');

    if ($op === 'resolve_username') {
        $name = trim((string)($input['username'] ?? ''));
        requireK(preg_match('/^[A-Za-z0-9_]{3,32}$/D', $name), 'Invalid username');
        $row = kq("SELECT user_id AS id,'direct' AS kind FROM users WHERE LOWER(username)=LOWER(?) LIMIT 1", $name)->fetch_assoc()
            ?: kq("SELECT group_id AS id,'group' AS kind FROM `groups` g WHERE LOWER(group_username)=LOWER(?) AND (join_policy IN ('open','approval') OR EXISTS(SELECT 1 FROM group_members m WHERE m.group_id=g.group_id AND m.user_id=?)) LIMIT 1", $name,$who)->fetch_assoc()
            ?: kq("SELECT channel_id AS id,'channel' AS kind FROM channels c WHERE LOWER(channel_username)=LOWER(?) AND (visibility='public' OR EXISTS(SELECT 1 FROM channel_members m WHERE m.channel_id=c.channel_id AND m.user_id=?)) LIMIT 1", $name,$who)->fetch_assoc();
        kok(['peer'=>$row]);
    }
    if (in_array($op, ['check_user', 'rename_user'], true)) {
        $name = ltrim(trim((string)($input['username'] ?? '')), '@');
        requireK(preg_match('/^[A-Za-z0-9_]{3,32}$/D', $name), 'Invalid username');
        $available = kUsernameAvailable($name, 'user', $who);
        if ($available && $op === 'rename_user') {
            $result = Auth::updateUsername($who, $name, $conn);
            $available = !empty($result['success']);
        }
        kok(['available'=>$available]);
    }

    if ($op === 'wall_offer') require __DIR__.'/wall_offer.php';
    if ($op === 'preview') require __DIR__.'/preview.php';
    if ($op === 'stories' || $op === 'topics') {
        require __DIR__ . '/community.php';
        exit;
    }

    if ($op === 'directory') {
        $term = trim((string) ($input['q'] ?? ''));
        $items = [];
        foreach (['group', 'channel'] as $k) {
            $policy = $k === 'group' ? 'join_policy' : 'visibility';
            $rs = kq(
                "SELECT a.{$k}_id AS id,a.{$k}_name AS title,a.{$k}_username AS username,a.{$k}_pic AS pic,a.$policy AS policy,b.role
                 FROM `{$k}s` a
                 LEFT JOIN {$k}_members b ON b.{$k}_id=a.{$k}_id AND b.user_id=?
                 WHERE (b.role IS NOT NULL OR a.$policy IN ('public','open','approval'))
                   AND (LOCATE(?,a.{$k}_name)>0 OR LOCATE(?,COALESCE(a.{$k}_username,''))>0)
                 ORDER BY b.role IS NULL,a.{$k}_name LIMIT 50",
                $who, $term, ltrim($term, '@')
            );
            foreach ($rs as $r) $items[] = ['kind' => $k] + $r;
        }
        kok(['items' => $items]);
    }

    $kind = (string) ($input['kind'] ?? '');
    requireK(in_array($kind, ['group', 'channel'], true));
    $group = $kind === 'group';
    $id = (int) ($input['id'] ?? 0);
    if ($op === 'check_username') {
        $uname = kNormalizeUsername($input['username'] ?? '');
        requireK($uname !== null, 'Invalid username');
        kok(['available' => kUsernameAvailable($uname, $kind, $id)]);
    }
    requireK($id > 0);
    $uid = (int) ($input['user'] ?? 0);
    $field = $kind . '_id';
    $members = $kind . '_members';
    $perms = $kind . '_admin_permissions';
    $reqTable = $group ? 'lc_group_requests' : 'lc_channel_requests';
    $member = $group ? 'member' : 'subscriber';
    $policy = $group ? 'join_policy' : 'visibility';
    $unameCol = $kind . '_username';

    $inTx = true;
    $conn->begin_transaction();
    $selectCols = $group
        ? "{$kind}_name AS title,{$kind}_description AS about,{$unameCol} AS username,{$kind}_pic AS pic,created_by,created_at,$policy AS policy,content_protection AS protect,lc_forum,slow_mode_seconds AS slow,default_send_messages,default_send_media,default_pin_messages,default_add_users,default_change_info"
        : "{$kind}_name AS title,{$kind}_description AS about,{$unameCol} AS username,{$kind}_pic AS pic,created_by,created_at,$policy AS policy,content_protection AS protect,join_request";
    $info = kq("SELECT $selectCols FROM `{$kind}s` WHERE $field=? FOR UPDATE", $id)->fetch_assoc();
    requireK($info, 'Chat not found');
    $p = $group ? Chat::getGroupPermissions($id, $who, $conn) : Chat::getChannelPermissions($id, $who, $conn);
    $memberCount = (int) kq("SELECT COUNT(*) FROM $members WHERE $field=?", $id)->fetch_row()[0];

    if ($op === 'info') {
        $discoverable = in_array($info['policy'], ['open', 'approval', 'public'], true);
        requireK($p || $discoverable, 'Not permitted');
        $pendingMe = !$p ? (kq("SELECT 1 FROM $reqTable WHERE $field=? AND user_id=?", $id, $who)->num_rows > 0) : false;
        $requestsPending = 0;
        if ($p && ($p['role'] === 'owner' || ($p['role'] === 'admin' && ($group ? $p['can_add_users'] : $p['can_manage'])))) {
            $requestsPending = (int) kq("SELECT COUNT(*) FROM $reqTable WHERE $field=?", $id)->fetch_row()[0];
        }
        $conn->commit();
        kok([
            'info' => [
                'title' => $info['title'],
                'about' => $info['about'] ?? '',
                'username' => $info['username'] ?? '',
                'pic' => $info['pic'] ?? '',
                'lc_forum' => (int)($info['lc_forum'] ?? 0),
                'created_by' => (int) $info['created_by'],
                'created_at' => $info['created_at'],
                'policy' => $info['policy'],
                'protect' => (int) $info['protect'],
                'slow' => $group ? (int) $info['slow'] : 0,
                'join_request' => $group ? (int) ($info['policy'] === 'approval') : (int) ($info['join_request'] ?? 0),
                'member_count' => $memberCount,
                'requests_pending' => $requestsPending,
                'default_rights' => $group ? [
                    'can_send_messages' => (int) $info['default_send_messages'],
                    'can_send_media' => (int) $info['default_send_media'],
                    'can_pin_messages' => (int) $info['default_pin_messages'],
                    'can_add_users' => (int) $info['default_add_users'],
                    'can_change_info' => (int) $info['default_change_info'],
                ] : null,
            ],
            'my_role' => $p ? $p['role'] : null,
            'my_rights' => $p,
            'pending_me' => $pendingMe,
        ]);
    }

    if ($op === 'join' && !$p) {
        $requiresApproval = $group ? ($info['policy'] === 'approval') : ($info['policy'] === 'public' && !empty($info['join_request']));
        requireK(in_array($info['policy'], ['open', 'approval', 'public'], true), 'Invite only');
        if ($requiresApproval) {
            kq("INSERT IGNORE INTO $reqTable ($field,user_id) VALUES(?,?)", $id, $who);
            $conn->commit();
            kok(['pending' => true]);
        }
        kq("INSERT INTO $members ($field,user_id,role) VALUES(?,?,?)", $id, $who, $member);
        kq("DELETE FROM $reqTable WHERE $field=? AND user_id=?", $id, $who);
        $conn->commit();
        kok(['pending' => false]);
    }

    if ($op === 'join' && $p) {
        $conn->commit();
        kok(['pending' => false]);
    }

    requireK($p);

    if ($op === 'leave') {
        requireK($p['role'] !== 'owner' && (int) $info['created_by'] !== $who, 'Owner cannot leave without deleting');
        kq("DELETE FROM $perms WHERE $field=? AND user_id=?", $id, $who);
        kq("DELETE FROM $members WHERE $field=? AND user_id=?", $id, $who);
        $conn->commit();
        kok([]);
    }

    $owner = $p['role'] === 'owner' || (int) $info['created_by'] === $who;
    $canEdit = $owner || ($group ? !empty($p['can_change_info']) : !empty($p['can_manage']));
    $canAdd = $owner || ($group ? !empty($p['can_add_users']) : !empty($p['can_manage']));
    $canRemove = $owner || ($group ? !empty($p['can_remove_users']) : !empty($p['can_manage']));

    // Allow regular members with default can_add_users permission to invite in groups
    if ($op === 'add' && $group && !empty($p['can_add_users'])) {
        requireK($uid > 0 && $uid !== $who && $uid !== (int) $info['created_by']);
        $target = kq("SELECT role FROM $members WHERE $field=? AND user_id=? FOR UPDATE", $id, $uid)->fetch_assoc();
        requireK(!$target && kq('SELECT user_id FROM users WHERE user_id=?', $uid)->num_rows, 'Cannot add this member');
        kq("DELETE FROM $reqTable WHERE $field=? AND user_id=?", $id, $uid);
        kq("INSERT INTO $members ($field,user_id,role) VALUES(?,?,?)", $id, $uid, $member);
        $conn->commit();
        kok([]);
    }

    // Allow regular members to list members (privacy-filtered profile fields) for native Members tab
    if ($op === 'list' && !$owner && $p['role'] !== 'admin') {
        $list = kq(
            "SELECT m.user_id,m.role,u.username,u.full_name,u.profile_pic,u.status,u.last_seen,
                    TIMESTAMPDIFF(SECOND, u.last_seen, NOW()) AS last_seen_age,
                    us.last_seen_privacy,us.last_seen_selected,us.profile_photo_privacy,
                    EXISTS(SELECT 1 FROM contacts c WHERE c.user_id=u.user_id AND c.contact_user_id=$who) AS is_contact
             FROM $members m
             JOIN users u ON u.user_id=m.user_id
             LEFT JOIN user_settings us ON us.user_id=u.user_id
             WHERE m.$field=? ORDER BY FIELD(m.role,'owner','admin','$member'), u.username",
            $id
        )->fetch_all(MYSQLI_ASSOC);
        foreach ($list as &$mRow) {
            $mRow = normalizeProfileRow($mRow);
            if (empty($mRow['profile_pic'])) $mRow['profile_pic'] = 'default.png';
            $isC = !empty($mRow['is_contact']);
            $mUid = (int) $mRow['user_id'];
            if ($mUid !== $who && lc_is_email_like_username($mRow['username'] ?? '')) $mRow['username'] = '';
            if (!canViewPrivacySetting($who, $mUid, $mRow['profile_photo_privacy'] ?? 'everyone', $isC)) $mRow['profile_pic'] = 'default.png';
            $canSeeLS = canViewLastSeen($who, $mUid, $mRow['last_seen_privacy'] ?? 'everyone', $mRow['last_seen_selected'] ?? '[]', $isC);
            lc_normalize_presence($mRow, $canSeeLS);
            unset($mRow['last_seen_privacy'], $mRow['last_seen_selected'], $mRow['profile_photo_privacy'], $mRow['is_contact']);
        }
        unset($mRow);
        $conn->commit();
        kok([
            'info' => [
                'title' => $info['title'],
                'about' => $info['about'] ?? '',
                'username' => $info['username'] ?? '',
                'pic' => $info['pic'] ?? '',
                'lc_forum' => (int)($info['lc_forum'] ?? 0),
                'created_by' => (int) $info['created_by'],
                'created_at' => $info['created_at'],
                'policy' => $info['policy'],
                'protect' => (int) $info['protect'],
                'slow' => $group ? (int) $info['slow'] : 0,
                'join_request' => $group ? (int) ($info['policy'] === 'approval') : (int) ($info['join_request'] ?? 0),
                'member_count' => $memberCount,
                'requests_pending' => 0,
                'default_rights' => $group ? [
                    'can_send_messages' => (int) $info['default_send_messages'],
                    'can_send_media' => (int) $info['default_send_media'],
                    'can_pin_messages' => (int) $info['default_pin_messages'],
                    'can_add_users' => (int) $info['default_add_users'],
                    'can_change_info' => (int) $info['default_change_info'],
                ] : null,
            ],
            'pending' => [],
            'list' => $list,
            'rights' => [],
            'owner' => false,
            'my_role' => $p['role'],
            'my_rights' => $p,
            'canAdd' => $group && !empty($p['can_add_users']),
            'canEdit' => $group && !empty($p['can_change_info']),
            'canRemove' => false,
            'kicked_count' => 0,
        ]);
    }

    if ($op === 'delete') {
        requireK($owner, 'Only owner can delete');
        kq("DELETE FROM `{$kind}s` WHERE $field=?", $id);
        $conn->commit();
        kok(['deleted' => true]);
    }

    if ($op === 'set_photo') {
        requireK($canEdit, 'Not permitted to change chat photo');
        $defaultPic = $group ? 'default_group.png' : 'default_channel.png';
        if (!empty($input['remove'])) {
            kq("UPDATE `{$kind}s` SET {$kind}_pic=? WHERE $field=?", $defaultPic, $id);
            $conn->commit();
            kok(['pic' => $defaultPic, 'image_url' => '']);
        }
        requireK(isset($_FILES['chat_pic']) && $_FILES['chat_pic']['error'] === UPLOAD_ERR_OK, 'No image uploaded');
        $maxBytes = defined('MAX_UPLOAD_BYTES') ? MAX_UPLOAD_BYTES : (100 * 1024 * 1024);
        requireK($_FILES['chat_pic']['size'] <= $maxBytes, 'Image file too large');
        $tmpName = $_FILES['chat_pic']['tmp_name'];
        $imgInfo = @getimagesize($tmpName);
        requireK($imgInfo !== false, 'Invalid or corrupt image file');
        $mimeToExt = [
            'image/jpeg' => 'jpg',
            'image/jpg' => 'jpg',
            'image/png' => 'png',
            'image/gif' => 'gif',
            'image/webp' => 'webp',
        ];
        $allowedExts = ['jpg', 'jpeg', 'png', 'gif', 'webp'];
        $ext = strtolower(pathinfo((string) ($_FILES['chat_pic']['name'] ?? ''), PATHINFO_EXTENSION));
        if (!in_array($ext, $allowedExts, true)) {
            $ext = $mimeToExt[strtolower((string) ($imgInfo['mime'] ?? ''))] ?? '';
        }
        requireK(in_array($ext, $allowedExts, true), 'Invalid image format (JPG, PNG, GIF, WEBP only)');
        $targetDir = IMAGE_UPLOAD_DIR;
        if (!is_dir($targetDir)) {
            @mkdir($targetDir, 0755, true);
        }
        $newFilename = ($group ? 'grp_' : 'chn_') . time() . '_' . bin2hex(random_bytes(8)) . '.' . $ext;
        requireK(move_uploaded_file($tmpName, $targetDir . $newFilename), 'Failed to save chat photo');
        kq("UPDATE `{$kind}s` SET {$kind}_pic=? WHERE $field=?", $newFilename, $id);
        $conn->commit();
        kok(['pic' => $newFilename, 'image_url' => 'uploads/images/' . $newFilename]);
    }

    if ($op === 'save' && $canEdit) {
        $title = array_key_exists('title', $input) ? trim((string) $input['title']) : (string) $info['title'];
        $about = array_key_exists('about', $input) ? trim((string) $input['about']) : (string) ($info['about'] ?? '');
        requireK($title !== '' && preg_match('/^.{1,100}$/usD', $title) && strlen($about) <= 4096, 'Check name and description');
        $mode = array_key_exists('policy', $input) ? (string) $input['policy'] : (string) $info['policy'];
        requireK(in_array($mode, $group ? ['open', 'approval', 'invite'] : ['public', 'private'], true), 'Invalid visibility');
        $username = array_key_exists('username', $input) ? kNormalizeUsername($input['username']) : ($info['username'] ?: null);
        if ($username !== null && strcasecmp($username, (string) ($info['username'] ?? '')) !== 0) {
            requireK(kUsernameAvailable($username, $kind, $id), 'Username is already taken');
        }
        $slow = array_key_exists('slow', $input) ? max(0, min(86400, (int) $input['slow'])) : (int) ($info['slow'] ?? 0);
        $protect = array_key_exists('protect', $input) ? (int) !empty($input['protect']) : (int) $info['protect'];
        if ($group) {
            $dr = is_array($input['default_rights'] ?? null) ? $input['default_rights'] : [];
            $dSendMsg = array_key_exists('can_send_messages', $dr) ? (int) !empty($dr['can_send_messages']) : (int) $info['default_send_messages'];
            $dSendMedia = array_key_exists('can_send_media', $dr) ? (int) !empty($dr['can_send_media']) : (int) $info['default_send_media'];
            $dPin = array_key_exists('can_pin_messages', $dr) ? (int) !empty($dr['can_pin_messages']) : (int) $info['default_pin_messages'];
            $dAdd = array_key_exists('can_add_users', $dr) ? (int) !empty($dr['can_add_users']) : (int) $info['default_add_users'];
            $dInfo = array_key_exists('can_change_info', $dr) ? (int) !empty($dr['can_change_info']) : (int) $info['default_change_info'];
            kq(
                "UPDATE `groups` SET group_name=?,group_description=?,group_username=?,join_policy=?,content_protection=?,slow_mode_seconds=?,default_send_messages=?,default_send_media=?,default_pin_messages=?,default_add_users=?,default_change_info=? WHERE group_id=?",
                $title, $about, $username, $mode, $protect, $slow, $dSendMsg, $dSendMedia, $dPin, $dAdd, $dInfo, $id
            );
        } else {
            $joinReq = array_key_exists('join_request', $input) ? (int) !empty($input['join_request']) : (int) ($info['join_request'] ?? 0);
            kq(
                "UPDATE channels SET channel_name=?,channel_description=?,channel_username=?,visibility=?,content_protection=?,join_request=? WHERE channel_id=?",
                $title, $about, $username, $mode, $protect, $joinReq, $id
            );
        }
        $conn->commit();
        kok([]);
    }

    requireK($owner || $p['role'] === 'admin');

    if ($op === 'approve_all' || $op === 'decline_all') {
        requireK($canAdd);
        if ($op === 'approve_all') {
            $reqs = kq("SELECT user_id FROM $reqTable WHERE $field=?", $id)->fetch_all(MYSQLI_ASSOC);
            foreach ($reqs as $r) {
                $rid = (int) $r['user_id'];
                kq("INSERT IGNORE INTO $members ($field,user_id,role) VALUES(?,?,?)", $id, $rid, $member);
            }
        }
        kq("DELETE FROM $reqTable WHERE $field=?", $id);
        $conn->commit();
        kok([]);
    }

    if ($op === 'decline' || $op === 'approve') {
        requireK($canAdd && $uid && kq("SELECT 1 FROM $reqTable WHERE $field=? AND user_id=?", $id, $uid)->num_rows);
        kq("DELETE FROM $reqTable WHERE $field=? AND user_id=?", $id, $uid);
        if ($op === 'approve') {
            kq("INSERT IGNORE INTO $members ($field,user_id,role) VALUES(?,?,?)", $id, $uid, $member);
        }
        $conn->commit();
        kok([]);
    }

    if ($op !== 'list') {
        requireK($uid > 0 && $uid !== $who && $uid !== (int) $info['created_by']);
        $target = kq("SELECT role FROM $members WHERE $field=? AND user_id=? FOR UPDATE", $id, $uid)->fetch_assoc();
        if ($op === 'add') {
            kq("DELETE FROM $reqTable WHERE $field=? AND user_id=?", $id, $uid);
            requireK($canAdd && !$target && kq('SELECT user_id FROM users WHERE user_id=?', $uid)->num_rows, 'Cannot add this member');
            kq("INSERT INTO $members ($field,user_id,role) VALUES(?,?,?)", $id, $uid, $member);
        } elseif ($op === 'restrict' && $group) {
            requireK($canRemove && $target && $target['role'] === 'member');
            $canSend = (int) !empty($input['rights']['can_send_messages']);
            $canMedia = (int) !empty($input['rights']['can_send_media']);
            $until = max(0, (int) ($input['until'] ?? 0));
            if ($until >= 2147483000) $until = 0;
            kq("DELETE FROM group_admin_permissions WHERE group_id=? AND user_id=?", $id, $uid);
            if (!$canSend || !$canMedia) {
                kq(
                    "INSERT INTO group_admin_permissions (group_id,user_id,can_send_messages,can_send_media,can_pin_messages,can_add_users,can_remove_users,can_change_info,restricted_until) VALUES(?,?,?,?,0,0,0,0,?)",
                    $id, $uid, $canSend, $canMedia, $until
                );
            }
        } elseif ($op === 'unrestrict' && $group) {
            requireK($canRemove && $target && $target['role'] === 'member');
            kq("DELETE FROM group_admin_permissions WHERE group_id=? AND user_id=?", $id, $uid);
        } else {
            requireK($target && $target['role'] !== 'owner' && ($owner || $target['role'] === $member));
            if ($op === 'remove') {
                requireK($canRemove);
                kq("DELETE FROM $perms WHERE $field=? AND user_id=?", $id, $uid);
                kq("DELETE FROM $members WHERE $field=? AND user_id=?", $id, $uid);
            } else {
                requireK($owner && $op === 'role' && in_array($input['role'] ?? '', [$member, 'admin'], true));
                $role = $input['role'];
                $allowed = $group
                    ? ['can_send_messages', 'can_send_media', 'can_pin_messages', 'can_add_users', 'can_remove_users', 'can_change_info']
                    : ['can_post', 'can_edit', 'can_delete', 'can_pin', 'can_manage'];
                kq("UPDATE $members SET role=? WHERE $field=? AND user_id=?", $role, $id, $uid);
                kq("DELETE FROM $perms WHERE $field=? AND user_id=?", $id, $uid);
                if ($role === 'admin') {
                    $values = array_map(fn($name) => (int) !empty($input['rights'][$name]), $allowed);
                    kq("INSERT INTO $perms ($field,user_id," . implode(',', $allowed) . ") VALUES(?,?," . implode(',', $values) . ")", $id, $uid);
                } elseif ($group && is_array($input['rights'] ?? null)) {
                    $sendMsg = array_key_exists('can_send_messages', $input['rights']) ? (int) !empty($input['rights']['can_send_messages']) : 1;
                    $sendMedia = array_key_exists('can_send_media', $input['rights']) ? (int) !empty($input['rights']['can_send_media']) : 1;
                    if (!$sendMsg || !$sendMedia) {
                        kq("INSERT INTO $perms ($field,user_id,can_send_messages,can_send_media,can_pin_messages,can_add_users,can_remove_users,can_change_info,restricted_until) VALUES(?,?,?,?,0,0,0,0,0)", $id, $uid, $sendMsg, $sendMedia);
                    }
                }
            }
        }
        $conn->commit();
        kok([]);
    }

    $list = kq(
        "SELECT m.user_id,m.role,u.username,u.full_name,u.profile_pic,u.status,u.last_seen,
                TIMESTAMPDIFF(SECOND, u.last_seen, NOW()) AS last_seen_age,
                us.last_seen_privacy,us.last_seen_selected,us.profile_photo_privacy,
                EXISTS(SELECT 1 FROM contacts c WHERE c.user_id=u.user_id AND c.contact_user_id=$who) AS is_contact
         FROM $members m
         JOIN users u ON u.user_id=m.user_id
         LEFT JOIN user_settings us ON us.user_id=u.user_id
         WHERE m.$field=? ORDER BY FIELD(m.role,'owner','admin','$member'), u.username",
        $id
    )->fetch_all(MYSQLI_ASSOC);
    foreach ($list as &$mRow) {
        $mRow = normalizeProfileRow($mRow);
        if (empty($mRow['profile_pic'])) $mRow['profile_pic'] = 'default.png';
        $isC = !empty($mRow['is_contact']);
        $mUid = (int) $mRow['user_id'];
        if ($mUid !== $who && lc_is_email_like_username($mRow['username'] ?? '')) $mRow['username'] = '';
        if (!canViewPrivacySetting($who, $mUid, $mRow['profile_photo_privacy'] ?? 'everyone', $isC)) $mRow['profile_pic'] = 'default.png';
        $canSeeLS = canViewLastSeen($who, $mUid, $mRow['last_seen_privacy'] ?? 'everyone', $mRow['last_seen_selected'] ?? '[]', $isC);
        lc_normalize_presence($mRow, $canSeeLS);
        unset($mRow['last_seen_privacy'], $mRow['last_seen_selected'], $mRow['profile_photo_privacy'], $mRow['is_contact']);
    }
    unset($mRow);
    $pending = $canAdd
        ? kq("SELECT r.user_id,u.username,u.full_name,u.profile_pic,UNIX_TIMESTAMP(r.requested_at) AS requested_at FROM $reqTable r JOIN users u ON u.user_id=r.user_id WHERE r.$field=? ORDER BY r.requested_at", $id)->fetch_all(MYSQLI_ASSOC)
        : [];
    foreach ($pending as &$pRow) {
        $pRow = normalizeProfileRow($pRow);
        if (empty($pRow['profile_pic'])) $pRow['profile_pic'] = 'default.png';
        if (lc_is_email_like_username($pRow['username'] ?? '')) $pRow['username'] = '';
    }
    unset($pRow);
    $rights = [];
    $kickedCount = 0;
    $memberRoles = array_column($list, 'role', 'user_id');
    foreach (kq("SELECT * FROM $perms WHERE $field=?", $id) as $r) {
        $ruid = (int) $r['user_id'];
        if ($group && ($memberRoles[$ruid] ?? '') === 'member') {
            $until = (int) ($r['restricted_until'] ?? 0);
            if ($until > 0 && $until <= time()) continue;
            if (empty($r['can_send_messages']) || empty($r['can_send_media'])) $kickedCount++;
        }
        $rights[$ruid] = $r;
    }
    $conn->commit();
    kok([
        'info' => [
            'title' => $info['title'],
            'about' => $info['about'] ?? '',
            'username' => $info['username'] ?? '',
                'lc_forum' => (int)($info['lc_forum'] ?? 0),
            'created_by' => (int) $info['created_by'],
            'created_at' => $info['created_at'],
            'policy' => $info['policy'],
            'protect' => (int) $info['protect'],
            'slow' => $group ? (int) $info['slow'] : 0,
            'join_request' => $group ? (int) ($info['policy'] === 'approval') : (int) ($info['join_request'] ?? 0),
            'member_count' => $memberCount,
            'requests_pending' => count($pending),
            'default_rights' => $group ? [
                'can_send_messages' => (int) $info['default_send_messages'],
                'can_send_media' => (int) $info['default_send_media'],
                'can_pin_messages' => (int) $info['default_pin_messages'],
                'can_add_users' => (int) $info['default_add_users'],
                'can_change_info' => (int) $info['default_change_info'],
            ] : null,
        ],
        'pending' => $pending,
        'list' => $list,
        'rights' => $rights,
        'owner' => $owner,
        'my_role' => $p['role'],
        'my_rights' => $p,
        'canAdd' => $canAdd,
        'canEdit' => $canEdit,
        'canRemove' => $canRemove,
        'kicked_count' => $kickedCount,
    ]);
} catch (Throwable $e) {
    if (!empty($inTx)) {
        try { $conn->rollback(); } catch (Throwable $_) {}
    }
    if (!($e instanceof DomainException)) {
        error_log('K service ' . $action . ' ' . $e->getCode() . ' line ' . $e->getLine());
    }
    echo json_encode([
        'success' => false,
        'message' => $e instanceof DomainException ? $e->getMessage() : 'Could not complete request'
    ]);
    exit;
}
