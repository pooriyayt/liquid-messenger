<?php
/**
 * Liquid Chat Web A — Automatic, idempotent, self-deleting database migration.
 * Adds missing tables and optional privacy/group/channel/feature columns without removing existing data.
 * Deletes itself automatically via unlink() after verifying the schema is complete.
 */
if (realpath($_SERVER['SCRIPT_FILENAME'] ?? '') === __FILE__) {
    http_response_code(404);
    exit;
}

function lc_weba_migrate(mysqli $db): array {
    $version = 'a-20261231-4';
    if (($_SESSION['lc_schema_version'] ?? '') === $version) {
        return ['migrated' => false, 'version' => $version, 'deleted' => !is_file(__FILE__)];
    }

    $run = static function (string $sql) use ($db) {
        $res = $db->query($sql);
        if (!$res) {
            throw new RuntimeException('Web A migration failed: ' . $db->error, (int) $db->errno);
        }
        return $res;
    };

    $needed = static function () use ($run): array {
        $statements = [];
        $tables = [];
        $columns = [];
        $rs = $run('SELECT TABLE_NAME, COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE()');
        while ($row = $rs->fetch_row()) {
            $tables[$row[0]] = true;
            $columns[$row[0]][$row[1]] = true;
        }

        if (!isset($tables['lc_schema_migrations'])) {
            $statements[] = "CREATE TABLE IF NOT EXISTS `lc_schema_migrations` (
                `version` VARCHAR(64) NOT NULL,
                `applied_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                PRIMARY KEY (`version`)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci";
        }

        if (!isset($tables['lc_channel_requests'])) {
            $statements[] = "CREATE TABLE IF NOT EXISTS `lc_channel_requests` (
                `channel_id` INT NOT NULL,
                `user_id` INT NOT NULL,
                `requested_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                PRIMARY KEY (`channel_id`, `user_id`),
                KEY `lc_ch_request_user` (`user_id`),
                FOREIGN KEY (`channel_id`) REFERENCES `channels`(`channel_id`) ON DELETE CASCADE,
                FOREIGN KEY (`user_id`) REFERENCES `users`(`user_id`) ON DELETE CASCADE
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4";
        }

        if (!isset($tables['lc_group_requests'])) {
            $statements[] = "CREATE TABLE IF NOT EXISTS `lc_group_requests` (
                `group_id` INT NOT NULL,
                `user_id` INT NOT NULL,
                `requested_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                PRIMARY KEY (`group_id`, `user_id`),
                KEY `lc_request_user` (`user_id`),
                FOREIGN KEY (`group_id`) REFERENCES `groups`(`group_id`) ON DELETE CASCADE,
                FOREIGN KEY (`user_id`) REFERENCES `users`(`user_id`) ON DELETE CASCADE
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4";
        }

        if (!isset($tables['lc_saved_music'])) {
            $statements[] = "CREATE TABLE IF NOT EXISTS `lc_saved_music` (
                `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
                `user_id` INT NOT NULL,
                `media_key` VARCHAR(128) NOT NULL,
                `message_id` INT DEFAULT NULL,
                `file_url` VARCHAR(512) NOT NULL,
                `title` VARCHAR(255) NOT NULL DEFAULT '',
                `performer` VARCHAR(255) NOT NULL DEFAULT '',
                `duration` INT UNSIGNED NOT NULL DEFAULT 0,
                `mime_type` VARCHAR(100) NOT NULL DEFAULT 'audio/mpeg',
                `file_size` INT UNSIGNED NOT NULL DEFAULT 0,
                `sort_order` INT NOT NULL DEFAULT 0,
                `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                PRIMARY KEY (`id`),
                UNIQUE KEY `uniq_lc_saved_music` (`user_id`, `media_key`),
                KEY `idx_lc_saved_music_user` (`user_id`, `sort_order`, `id`)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci";
        }

        if (!isset($tables['lc_chat_folders'])) {
            $statements[] = "CREATE TABLE IF NOT EXISTS `lc_chat_folders` (
                `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
                `user_id` INT NOT NULL,
                `folder_id` INT NOT NULL,
                `title` VARCHAR(64) NOT NULL,
                `emoticon` VARCHAR(32) NOT NULL DEFAULT '',
                `color` TINYINT DEFAULT NULL,
                `filter_json` MEDIUMTEXT NOT NULL,
                `sort_order` INT NOT NULL DEFAULT 0,
                `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                PRIMARY KEY (`id`),
                UNIQUE KEY `uniq_lc_folder` (`user_id`, `folder_id`),
                KEY `idx_lc_folder_user` (`user_id`, `sort_order`)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci";
        }

        if (!isset($tables['lc_chat_wallpapers'])) {
            $statements[] = "CREATE TABLE IF NOT EXISTS `lc_chat_wallpapers` (
                `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
                `user_id` INT NOT NULL,
                `chat_key` VARCHAR(64) NOT NULL,
                `slug` VARCHAR(128) NOT NULL DEFAULT '',
                `file_url` VARCHAR(512) NOT NULL DEFAULT '',
                `is_blurred` TINYINT(1) NOT NULL DEFAULT 0,
                `intensity` SMALLINT NOT NULL DEFAULT 50,
                `settings_json` MEDIUMTEXT DEFAULT NULL,
                `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                PRIMARY KEY (`id`),
                UNIQUE KEY `uniq_lc_chat_wp` (`user_id`, `chat_key`)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci";
        }

        if (!isset($tables['lc_personal_avatars'])) {
            $statements[] = "CREATE TABLE IF NOT EXISTS `lc_personal_avatars` (
                `user_id` INT NOT NULL,
                `target_user_id` INT NOT NULL,
                `file_url` VARCHAR(512) NOT NULL,
                `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                PRIMARY KEY (`user_id`, `target_user_id`)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci";
        }

        if (!isset($tables['lc_saved_gifs'])) {
            $statements[] = "CREATE TABLE IF NOT EXISTS `lc_saved_gifs` (
                `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
                `user_id` INT NOT NULL,
                `gif_key` VARCHAR(128) NOT NULL,
                `file_url` VARCHAR(512) NOT NULL,
                `mime_type` VARCHAR(100) NOT NULL DEFAULT 'video/mp4',
                `width` INT UNSIGNED NOT NULL DEFAULT 320,
                `height` INT UNSIGNED NOT NULL DEFAULT 240,
                `duration` INT UNSIGNED NOT NULL DEFAULT 0,
                `file_size` INT UNSIGNED NOT NULL DEFAULT 0,
                `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                PRIMARY KEY (`id`),
                UNIQUE KEY `uniq_lc_saved_gif` (`user_id`, `gif_key`),
                KEY `idx_lc_saved_gif_user` (`user_id`, `id`)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci";
        }

        if (!isset($tables['lc_topics'])) {
            $statements[] = "CREATE TABLE IF NOT EXISTS lc_topics (
                id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY, group_id INT NOT NULL, author INT NOT NULL,
                title VARCHAR(128) NOT NULL, color INT NOT NULL, emoji VARCHAR(96) DEFAULT NULL,
                closed TINYINT DEFAULT 0, pinned TINYINT DEFAULT 0, created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                KEY topic_group(group_id)
            ) ENGINE=InnoDB AUTO_INCREMENT=1000000000 DEFAULT CHARSET=utf8mb4";
        }
        if (!isset($tables['lc_stories'])) {
            $statements[] = "CREATE TABLE IF NOT EXISTS lc_stories (
                id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, author INT NOT NULL,
                mime VARCHAR(32) NOT NULL, media MEDIUMBLOB NOT NULL, caption VARCHAR(512) NOT NULL,
                expires_at DATETIME NOT NULL, KEY expiry(expires_at), KEY author_expiry(author,expires_at)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4";
        }
        if (!isset($tables['lc_story_views'])) {
            $statements[] = "CREATE TABLE IF NOT EXISTS lc_story_views (
                story_id BIGINT UNSIGNED NOT NULL, viewer INT NOT NULL, PRIMARY KEY(story_id,viewer),
                FOREIGN KEY(story_id) REFERENCES lc_stories(id) ON DELETE CASCADE
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4";
        }
        $extraColumns = [
            'messages' => ['lc_topic_id' => 'INT UNSIGNED NOT NULL DEFAULT 1'],
            'user_settings' => [
                'last_seen_privacy' => "VARCHAR(16) NOT NULL DEFAULT 'everyone'",
                'last_seen_selected' => 'TEXT DEFAULT NULL',
                'profile_photo_privacy' => "VARCHAR(16) NOT NULL DEFAULT 'everyone'",
                'bio_privacy' => "VARCHAR(16) NOT NULL DEFAULT 'everyone'",
                'emoji_status' => 'VARCHAR(128) DEFAULT NULL',
                'birthday' => 'VARCHAR(32) DEFAULT NULL',
            ],
            'groups' => [
                'lc_forum' => 'TINYINT NOT NULL DEFAULT 0',
                'group_username' => 'VARCHAR(50) NULL',
                'content_protection' => 'TINYINT(1) NOT NULL DEFAULT 0',
                'default_send_messages' => 'TINYINT(1) NOT NULL DEFAULT 1',
                'default_send_media' => 'TINYINT(1) NOT NULL DEFAULT 1',
                'default_pin_messages' => 'TINYINT(1) NOT NULL DEFAULT 0',
                'default_add_users' => 'TINYINT(1) NOT NULL DEFAULT 1',
                'default_change_info' => 'TINYINT(1) NOT NULL DEFAULT 0',
            ],
            'group_admin_permissions' => [
                'restricted_until' => 'BIGINT UNSIGNED NOT NULL DEFAULT 0',
            ],
            'channels' => [
                'content_protection' => 'TINYINT(1) NOT NULL DEFAULT 0',
                'join_request' => 'TINYINT(1) NOT NULL DEFAULT 0',
            ],
        ];

        foreach ($extraColumns as $table => $cols) {
            if (!isset($tables[$table])) {
                continue;
            }
            foreach ($cols as $col => $def) {
                if (!isset($columns[$table][$col])) {
                    $statements[] = "ALTER TABLE `$table` ADD COLUMN `$col` $def";
                }
            }
        }

        if (isset($tables['messages'])) {
            $mtRes = $run("SHOW COLUMNS FROM `messages` LIKE 'message_type'");
            $mtRow = $mtRes->fetch_assoc();
            if ($mtRow && stripos((string) ($mtRow['Type'] ?? ''), 'enum') !== false) {
                $statements[] = "ALTER TABLE `messages` MODIFY COLUMN `message_type` VARCHAR(32) NOT NULL DEFAULT 'text'";
            }
        }

        return $statements;
    };

    $work = $needed();
    if ($work) {
        $lockedRow = $run("SELECT GET_LOCK(CONCAT('lc_a_', MD5(DATABASE())), 15)")->fetch_row();
        if (empty($lockedRow[0])) {
            throw new RuntimeException('Web A migration lock busy');
        }
        try {
            foreach ($needed() as $stmt) {
                $run($stmt);
            }
            if ($needed()) {
                throw new RuntimeException('Web A migration incomplete after apply');
            }
        } finally {
            $db->query("SELECT RELEASE_LOCK(CONCAT('lc_a_', MD5(DATABASE())))");
        }
    }

    $stmt = $db->prepare('INSERT IGNORE INTO `lc_schema_migrations` (`version`) VALUES (?)');
    if ($stmt) {
        $stmt->bind_param('s', $version);
        $stmt->execute();
        $stmt->close();
    }

    $_SESSION['lc_schema_version'] = $version;

    // Self-delete after confirming every required table/column is present.
    $deleted = false;
    if (empty($needed()) && is_file(__FILE__)) {
        $deleted = @unlink(__FILE__);
    }

    return ['migrated' => (bool) $work, 'version' => $version, 'deleted' => $deleted];
}
