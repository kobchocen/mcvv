-- Automatické a ruční profilovky běžců: metadata o zdroji, ořezu a zámku.
-- Jen nová tabulka, existující data v webimages se nemění.

-- CreateTable
CREATE TABLE `runner_portrait_meta` (
    `bezec_id` CHAR(8) NOT NULL,
    `source` VARCHAR(16) NOT NULL,
    `fotka_id` INTEGER NULL,
    `rok` SMALLINT NULL,
    `locked` BOOLEAN NOT NULL DEFAULT false,
    `crop_x` INTEGER NULL,
    `crop_y` INTEGER NULL,
    `crop_size` INTEGER NULL,
    `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `runner_portrait_meta_locked_idx`(`locked`),
    INDEX `runner_portrait_meta_rok_idx`(`rok`),
    PRIMARY KEY (`bezec_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `runner_portrait_meta` ADD CONSTRAINT `runner_portrait_meta_bezec_id_fkey` FOREIGN KEY (`bezec_id`) REFERENCES `cis_bezec`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
