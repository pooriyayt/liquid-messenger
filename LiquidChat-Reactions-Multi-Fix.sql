-- Liquid Chat: allow more than one reaction per user on the same message.
-- Run this in phpMyAdmin on the Liquid Chat database.
-- The website database user cannot ALTER tables; phpMyAdmin usually can.

SHOW FULL COLUMNS FROM `message_reactions` LIKE 'reaction';
SHOW INDEX FROM `message_reactions`;

ALTER TABLE `message_reactions`
  MODIFY `reaction` VARCHAR(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL;

-- If SHOW INDEX has a unique key that is only (message_id, user_id),
-- drop that key and keep a unique key on (message_id, user_id, reaction).
-- Example, replace INDEX_NAME with the name shown by SHOW INDEX:
-- ALTER TABLE `message_reactions` DROP INDEX `INDEX_NAME`;
-- ALTER TABLE `message_reactions`
--   ADD UNIQUE KEY `uniq_message_user_reaction` (`message_id`, `user_id`, `reaction`);

SHOW FULL COLUMNS FROM `message_reactions` LIKE 'reaction';
SHOW INDEX FROM `message_reactions`;
