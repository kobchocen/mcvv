-- Úloha hromadného přegenerování profilovek běžců na pozadí (řízeno minutovým cronem).
-- Aditivní migrace: pouze nová tabulka, existující data se nemění.

-- CreateTable
CREATE TABLE `runner_portrait_job` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `status` VARCHAR(16) NOT NULL,
    `rok` SMALLINT NULL,
    `force_unchanged` BOOLEAN NOT NULL DEFAULT false,
    `last_runner_id` CHAR(8) NULL,
    `total_count` INTEGER NOT NULL DEFAULT 0,
    `processed_count` INTEGER NOT NULL DEFAULT 0,
    `created_count` INTEGER NOT NULL DEFAULT 0,
    `updated_count` INTEGER NOT NULL DEFAULT 0,
    `skipped_locked_count` INTEGER NOT NULL DEFAULT 0,
    `skipped_unchanged_count` INTEGER NOT NULL DEFAULT 0,
    `failed_count` INTEGER NOT NULL DEFAULT 0,
    `last_error` VARCHAR(500) NULL,
    `started_by` VARCHAR(255) NULL,
    `started_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `finished_at` DATETIME(3) NULL,
    `lease_until` DATETIME(3) NULL,

    INDEX `runner_portrait_job_status_id_idx`(`status`, `id`),
    INDEX `runner_portrait_job_started_at_idx`(`started_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
