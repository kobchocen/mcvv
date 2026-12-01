-- Profilová fotka účtu (`mcvv_user.avatar_url`) z Google přihlášení.
-- Migrace jen přidává sloupec, existující tabulky ani data se nemění.

ALTER TABLE `mcvv_user` ADD COLUMN `avatar_url` VARCHAR(512) NULL;
