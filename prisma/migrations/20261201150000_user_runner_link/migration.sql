-- Propojení účtu (`mcvv_user`) s ID běžce. Migrace jen přidává sloupce a indexy,
-- existující tabulky ani data se nemění. Bez cizího klíče na `cis_bezec`: id běžce
-- se mění sloučením a změnou pohlaví, vazba se přesouvá v kódu.
-- Unikátní index na `runner_id` (NULL se může opakovat): jeden běžec patří nejvýš jednomu účtu.

ALTER TABLE `mcvv_user` ADD COLUMN `runner_id` VARCHAR(8) NULL;
ALTER TABLE `mcvv_user` ADD COLUMN `requested_runner_id` VARCHAR(8) NULL;
ALTER TABLE `mcvv_user` ADD COLUMN `runner_claim_requested_at` DATETIME(3) NULL;
ALTER TABLE `mcvv_user` ADD COLUMN `runner_claim_note` VARCHAR(255) NULL;

CREATE UNIQUE INDEX `mcvv_user_runner_id_key` ON `mcvv_user`(`runner_id`);
CREATE INDEX `mcvv_user_requested_runner_id_idx` ON `mcvv_user`(`requested_runner_id`);
