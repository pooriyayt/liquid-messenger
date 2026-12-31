-- Liquid Chat Web A 4. Select the existing application database before importing.

SET NAMES utf8mb4;

CREATE TABLE IF NOT EXISTS `lc_schema_migrations` (
                `version` VARCHAR(64) NOT NULL,
                `applied_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                PRIMARY KEY (`version`)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `lc_channel_requests` (
                `channel_id` INT NOT NULL,
                `user_id` INT NOT NULL,
                `requested_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                PRIMARY KEY (`channel_id`, `user_id`),
                KEY `lc_ch_request_user` (`user_id`)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS `lc_group_requests` (
                `group_id` INT NOT NULL,
                `user_id` INT NOT NULL,
                `requested_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                PRIMARY KEY (`group_id`, `user_id`),
                KEY `lc_request_user` (`user_id`)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS `lc_saved_music` (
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
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `lc_chat_folders` (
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
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `lc_chat_wallpapers` (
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
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `lc_personal_avatars` (
                `user_id` INT NOT NULL,
                `target_user_id` INT NOT NULL,
                `file_url` VARCHAR(512) NOT NULL,
                `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                PRIMARY KEY (`user_id`, `target_user_id`)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `lc_saved_gifs` (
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
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS lc_topics (
                id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY, group_id INT NOT NULL, author INT NOT NULL,
                title VARCHAR(128) NOT NULL, color INT NOT NULL, emoji VARCHAR(96) DEFAULT NULL,
                closed TINYINT DEFAULT 0, pinned TINYINT DEFAULT 0, created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                KEY topic_group(group_id)
            ) ENGINE=InnoDB AUTO_INCREMENT=1000000000 DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS lc_stories (
                id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, author INT NOT NULL,
                mime VARCHAR(32) NOT NULL, media MEDIUMBLOB NOT NULL, caption VARCHAR(512) NOT NULL,
                expires_at DATETIME NOT NULL, KEY expiry(expires_at), KEY author_expiry(author,expires_at)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS lc_story_views (
                story_id BIGINT UNSIGNED NOT NULL, viewer INT NOT NULL, PRIMARY KEY(story_id,viewer),
                FOREIGN KEY(story_id) REFERENCES lc_stories(id) ON DELETE CASCADE
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS lc_saved_sources (
 message_id BIGINT UNSIGNED PRIMARY KEY, owner_id BIGINT UNSIGNED NOT NULL,
 source_key VARCHAR(40) NOT NULL, source_title VARCHAR(255) NOT NULL,
 INDEX owner_source(owner_id,source_key)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

SET @lc_sql = IF(NOT EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='messages' AND COLUMN_NAME='lc_topic_id'), 'ALTER TABLE `messages` ADD COLUMN `lc_topic_id` INT UNSIGNED NOT NULL DEFAULT 1', 'DO 0');
PREPARE lc_stmt FROM @lc_sql;
EXECUTE lc_stmt;
DEALLOCATE PREPARE lc_stmt;

SET @lc_sql = IF(NOT EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='user_settings' AND COLUMN_NAME='last_seen_privacy'), 'ALTER TABLE `user_settings` ADD COLUMN `last_seen_privacy` VARCHAR(16) NOT NULL DEFAULT ''everyone''', 'DO 0');
PREPARE lc_stmt FROM @lc_sql;
EXECUTE lc_stmt;
DEALLOCATE PREPARE lc_stmt;

SET @lc_sql = IF(NOT EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='user_settings' AND COLUMN_NAME='last_seen_selected'), 'ALTER TABLE `user_settings` ADD COLUMN `last_seen_selected` TEXT DEFAULT NULL', 'DO 0');
PREPARE lc_stmt FROM @lc_sql;
EXECUTE lc_stmt;
DEALLOCATE PREPARE lc_stmt;

SET @lc_sql = IF(NOT EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='user_settings' AND COLUMN_NAME='profile_photo_privacy'), 'ALTER TABLE `user_settings` ADD COLUMN `profile_photo_privacy` VARCHAR(16) NOT NULL DEFAULT ''everyone''', 'DO 0');
PREPARE lc_stmt FROM @lc_sql;
EXECUTE lc_stmt;
DEALLOCATE PREPARE lc_stmt;

SET @lc_sql = IF(NOT EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='user_settings' AND COLUMN_NAME='bio_privacy'), 'ALTER TABLE `user_settings` ADD COLUMN `bio_privacy` VARCHAR(16) NOT NULL DEFAULT ''everyone''', 'DO 0');
PREPARE lc_stmt FROM @lc_sql;
EXECUTE lc_stmt;
DEALLOCATE PREPARE lc_stmt;

SET @lc_sql = IF(NOT EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='user_settings' AND COLUMN_NAME='emoji_status'), 'ALTER TABLE `user_settings` ADD COLUMN `emoji_status` VARCHAR(128) DEFAULT NULL', 'DO 0');
PREPARE lc_stmt FROM @lc_sql;
EXECUTE lc_stmt;
DEALLOCATE PREPARE lc_stmt;

SET @lc_sql = IF(NOT EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='user_settings' AND COLUMN_NAME='birthday'), 'ALTER TABLE `user_settings` ADD COLUMN `birthday` VARCHAR(32) DEFAULT NULL', 'DO 0');
PREPARE lc_stmt FROM @lc_sql;
EXECUTE lc_stmt;
DEALLOCATE PREPARE lc_stmt;

SET @lc_sql = IF(NOT EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='groups' AND COLUMN_NAME='lc_forum'), 'ALTER TABLE `groups` ADD COLUMN `lc_forum` TINYINT NOT NULL DEFAULT 0', 'DO 0');
PREPARE lc_stmt FROM @lc_sql;
EXECUTE lc_stmt;
DEALLOCATE PREPARE lc_stmt;

SET @lc_sql = IF(NOT EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='groups' AND COLUMN_NAME='group_username'), 'ALTER TABLE `groups` ADD COLUMN `group_username` VARCHAR(50) NULL', 'DO 0');
PREPARE lc_stmt FROM @lc_sql;
EXECUTE lc_stmt;
DEALLOCATE PREPARE lc_stmt;

SET @lc_sql = IF(NOT EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='groups' AND COLUMN_NAME='content_protection'), 'ALTER TABLE `groups` ADD COLUMN `content_protection` TINYINT(1) NOT NULL DEFAULT 0', 'DO 0');
PREPARE lc_stmt FROM @lc_sql;
EXECUTE lc_stmt;
DEALLOCATE PREPARE lc_stmt;

SET @lc_sql = IF(NOT EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='groups' AND COLUMN_NAME='default_send_messages'), 'ALTER TABLE `groups` ADD COLUMN `default_send_messages` TINYINT(1) NOT NULL DEFAULT 1', 'DO 0');
PREPARE lc_stmt FROM @lc_sql;
EXECUTE lc_stmt;
DEALLOCATE PREPARE lc_stmt;

SET @lc_sql = IF(NOT EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='groups' AND COLUMN_NAME='default_send_media'), 'ALTER TABLE `groups` ADD COLUMN `default_send_media` TINYINT(1) NOT NULL DEFAULT 1', 'DO 0');
PREPARE lc_stmt FROM @lc_sql;
EXECUTE lc_stmt;
DEALLOCATE PREPARE lc_stmt;

SET @lc_sql = IF(NOT EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='groups' AND COLUMN_NAME='default_pin_messages'), 'ALTER TABLE `groups` ADD COLUMN `default_pin_messages` TINYINT(1) NOT NULL DEFAULT 0', 'DO 0');
PREPARE lc_stmt FROM @lc_sql;
EXECUTE lc_stmt;
DEALLOCATE PREPARE lc_stmt;

SET @lc_sql = IF(NOT EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='groups' AND COLUMN_NAME='default_add_users'), 'ALTER TABLE `groups` ADD COLUMN `default_add_users` TINYINT(1) NOT NULL DEFAULT 1', 'DO 0');
PREPARE lc_stmt FROM @lc_sql;
EXECUTE lc_stmt;
DEALLOCATE PREPARE lc_stmt;

SET @lc_sql = IF(NOT EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='groups' AND COLUMN_NAME='default_change_info'), 'ALTER TABLE `groups` ADD COLUMN `default_change_info` TINYINT(1) NOT NULL DEFAULT 0', 'DO 0');
PREPARE lc_stmt FROM @lc_sql;
EXECUTE lc_stmt;
DEALLOCATE PREPARE lc_stmt;

SET @lc_sql = IF(NOT EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='group_admin_permissions' AND COLUMN_NAME='restricted_until'), 'ALTER TABLE `group_admin_permissions` ADD COLUMN `restricted_until` BIGINT UNSIGNED NOT NULL DEFAULT 0', 'DO 0');
PREPARE lc_stmt FROM @lc_sql;
EXECUTE lc_stmt;
DEALLOCATE PREPARE lc_stmt;

SET @lc_sql = IF(NOT EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='channels' AND COLUMN_NAME='content_protection'), 'ALTER TABLE `channels` ADD COLUMN `content_protection` TINYINT(1) NOT NULL DEFAULT 0', 'DO 0');
PREPARE lc_stmt FROM @lc_sql;
EXECUTE lc_stmt;
DEALLOCATE PREPARE lc_stmt;

SET @lc_sql = IF(NOT EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='channels' AND COLUMN_NAME='join_request'), 'ALTER TABLE `channels` ADD COLUMN `join_request` TINYINT(1) NOT NULL DEFAULT 0', 'DO 0');
PREPARE lc_stmt FROM @lc_sql;
EXECUTE lc_stmt;
DEALLOCATE PREPARE lc_stmt;

SET @lc_sql = IF(EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='messages' AND COLUMN_NAME='message_type' AND DATA_TYPE='enum'), 'ALTER TABLE messages MODIFY COLUMN message_type VARCHAR(32) NOT NULL DEFAULT ''text''', 'DO 0');
PREPARE lc_stmt FROM @lc_sql;
EXECUTE lc_stmt;
DEALLOCATE PREPARE lc_stmt;

INSERT IGNORE INTO lc_schema_migrations (version) VALUES ('a-20261231-4');
SELECT 'Web A migration complete' AS status;