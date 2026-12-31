<?php
// Per-account dialog flags. No message bodies or encryption keys are stored here.
const LC_DIALOG_SCHEMA = <<<'SQL'
CREATE TABLE IF NOT EXISTS lc_dialog_preferences (
    user_id INT NOT NULL,
    chat_type ENUM('direct','group','channel','saved') NOT NULL,
    chat_id INT NOT NULL,
    archived TINYINT UNSIGNED NOT NULL DEFAULT 0,
    muted TINYINT UNSIGNED DEFAULT NULL,
    muted_until BIGINT UNSIGNED NOT NULL DEFAULT 0,
    manual_unread TINYINT UNSIGNED NOT NULL DEFAULT 0,
    PRIMARY KEY (user_id, chat_type, chat_id),
    KEY lc_dialog_mute (chat_type, chat_id, muted, user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
SQL;

function lc_dialog_id(array $row): int {
    $key = $row['type'] === 'group' ? 'group_id' : ($row['type'] === 'channel' ? 'channel_id' : 'user_id');
    return (int)($row[$key] ?? 0);
}

function lc_dialog_prefs_ready(mysqli $db): bool {
    $check = $db->query("SELECT 1 FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='lc_dialog_preferences' LIMIT 1");
    return $check && $check->num_rows > 0;
}

function lc_dialog_decorate(mysqli $db, int $uid, array &$rows): void {
    if (!$rows || !lc_dialog_prefs_ready($db)) return;
    $stmt = $db->prepare('SELECT * FROM lc_dialog_preferences WHERE user_id=?');
    $stmt->bind_param('i', $uid);
    $stmt->execute();
    $result = $stmt->get_result();
    $map = [];
    while ($pref = $result->fetch_assoc()) {
        $map[$pref['chat_type'] . ':' . $pref['chat_id']] = $pref;
    }
    foreach ($rows as &$row) {
        $pref = $map[$row['type'] . ':' . lc_dialog_id($row)] ?? null;
        if (!$pref) continue;
        $row['is_archived'] = (int)$pref['archived'];
        $row['manual_unread'] = (int)$pref['manual_unread'];
        if ($pref['muted'] !== null) {
            $until=(int)($pref['muted_until'] ?? 0);
            $row['muted_until']=$until;
            $row['is_muted']=(int)($pref['muted'] && (!$until || $until>time()));
        }
    }
    unset($row);
}

function lc_dialog_save(mysqli $db, int $uid, array $input): array {
    $type = $input['chatType'] ?? null;
    $id = $input['chatId'] ?? null;
    $field = $input['field'] ?? null;
    $flag = $input['value'] ?? null;
    if (!in_array($type, ['direct','group','channel','saved'], true) ||
        !is_int($id) || $id < 1 || !is_bool($flag) ||
        !in_array($field, ['archived','muted','manual_unread'], true)) {
        throw new InvalidArgumentException('Invalid preference');
    }
    $allowed = false;
    foreach (Chat::getConversations($uid, $db) as $chat) {
        if ($chat['type'] === $type && lc_dialog_id($chat) === $id) {
            $allowed = true;
            break;
        }
    }
    if (!$allowed) throw new OutOfBoundsException('Chat unavailable');
    if (!lc_dialog_prefs_ready($db) && !$db->query(LC_DIALOG_SCHEMA)) {
        throw new RuntimeException('Schema unavailable');
    }
    // Only the enumerated column above varies. Independent switches never overwrite one another.
    $value = (int)$flag;
    if ($field === 'muted' && $db->query("SHOW COLUMNS FROM lc_dialog_preferences LIKE 'muted_until'")->num_rows) {
        $until=$flag ? max(0,(int)($input['until'] ?? 0)) : 0;
        $stmt=$db->prepare("INSERT INTO lc_dialog_preferences (user_id,chat_type,chat_id,muted,muted_until) VALUES (?,?,?,?,?) ON DUPLICATE KEY UPDATE muted=?,muted_until=?");
        $stmt->bind_param('isiiiii',$uid,$type,$id,$value,$until,$value,$until);
    } else {
    $stmt = $db->prepare("INSERT INTO lc_dialog_preferences (user_id,chat_type,chat_id,$field) VALUES (?,?,?,?) ON DUPLICATE KEY UPDATE $field=?");
    $stmt->bind_param('isiii', $uid, $type, $id, $value, $value);
    }
    if (!$stmt->execute()) throw new RuntimeException('Preference write failed');
    return ['success'=>true, 'field'=>$field, 'value'=>$flag];
}

function lc_dialog_push_targets(mysqli $db, array $targets, string $type, int $id): array {
    if (!$targets || !lc_dialog_prefs_ready($db)) return $targets;
    $stmt = $db->prepare('SELECT * FROM lc_dialog_preferences WHERE chat_type=? AND chat_id=? AND muted=1');
    $stmt->bind_param('si', $type, $id);
    $stmt->execute();
    $result = $stmt->get_result();
    $muted = [];
    while ($row = $result->fetch_assoc()) {
        if (empty($row['muted_until']) || (int)$row['muted_until']>time()) $muted[] = (int)$row['user_id'];
    }
    return array_values(array_diff($targets, $muted));
}
