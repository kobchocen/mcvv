-- DNF (#538, varianta B) a znovuzveřejnění oficiálních výsledků (MD-153). Jen nové tabulky,
-- existující data ani tabulky se nemění.

-- Označení DNF čísla v ročníku (aktuální stav, deník v auditu).
CREATE TABLE `mcvv_dnf` (
    `rok` SMALLINT NOT NULL,
    `cislo` SMALLINT NOT NULL,
    `duvod` VARCHAR(255) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    PRIMARY KEY (`rok`, `cislo`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- Oficiální DNF ročníku (bez času; statistiky ho nečtou).
CREATE TABLE `mcvv_time_dnf` (
    `bezec_id` CHAR(8) NOT NULL,
    `rok` SMALLINT NOT NULL,
    `klub_id` VARCHAR(8) NOT NULL,
    `kateg_id` CHAR(1) NOT NULL,
    `cislo` SMALLINT NOT NULL,
    `bezec_name` VARCHAR(50) NULL,
    `klub_name` VARCHAR(50) NULL,

    INDEX `mcvv_time_dnf_bezec_id_idx`(`bezec_id`),
    PRIMARY KEY (`rok`, `bezec_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- Běžec s DNF má historii: smazat ho nejde, změna id (sloučení) se propíše.
ALTER TABLE `mcvv_time_dnf` ADD CONSTRAINT `mcvv_time_dnf_bezec_id_fkey` FOREIGN KEY (`bezec_id`) REFERENCES `cis_bezec`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
