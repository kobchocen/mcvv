-- A4 (chyba Tomalík): přihláška si pamatuje, že už byla potvrzená. Po úpravě (přidání běžce)
-- a opětovném plném zaplacení se vrací rovnou na Potvrzenou (5) a druhý potvrzovací e-mail
-- neodejde. Jen aditivní nullable sloupec + doplnění z existujících dat (ostré ročníky < 9000).
ALTER TABLE `mcvv_prihlaska_meta` ADD COLUMN `potvrzeno_at` DATETIME(3) NULL;

-- 1) Teď potvrzené (stav 5).
INSERT INTO `mcvv_prihlaska_meta` (`rok`, `id`, `potvrzeno_at`)
SELECT p.`rok`, p.`id`, CURRENT_TIMESTAMP(3)
FROM `mcvv_prihlaska` p
WHERE p.`stav` = 5 AND p.`rok` < 9000
ON DUPLICATE KEY UPDATE `potvrzeno_at` = COALESCE(`potvrzeno_at`, CURRENT_TIMESTAMP(3));

-- 2) Dřív potvrzené ručně nebo automaticky (0 Kč) podle auditu.
INSERT INTO `mcvv_prihlaska_meta` (`rok`, `id`, `potvrzeno_at`)
SELECT DISTINCT p.`rok`, p.`id`, CURRENT_TIMESTAMP(3)
FROM `mcvv_audit_log` a
JOIN `mcvv_prihlaska` p ON a.`target` = CONCAT('registration:', p.`rok`, '/', p.`id`)
WHERE a.`action` IN ('registration.confirmed', 'entry.auto_confirmed_free') AND p.`rok` < 9000
ON DUPLICATE KEY UPDATE `potvrzeno_at` = COALESCE(`potvrzeno_at`, CURRENT_TIMESTAMP(3));

-- 3) Dřív auto-potvrzené po platbě z Fio.
INSERT INTO `mcvv_prihlaska_meta` (`rok`, `id`, `potvrzeno_at`)
SELECT DISTINCT p.`rok`, p.`id`, CURRENT_TIMESTAMP(3)
FROM `mcvv_bank_tx` b
JOIN `mcvv_prihlaska` p ON p.`rok` = b.`rok` AND p.`id` = b.`prihlaska_id`
WHERE b.`auto_potvrzeno` = 1 AND b.`rok` < 9000
ON DUPLICATE KEY UPDATE `potvrzeno_at` = COALESCE(`potvrzeno_at`, CURRENT_TIMESTAMP(3));
