-- Doplní `mcvv_prihlaska_radek.created` u řádků přidaných z webu (přihláška), kde se čas
-- nezapisoval (NULL). Čas = poslední auditní záznam `entry.runner_added` téhož běžce na téže
-- přihlášce. Bez času se dohlášený běžec u dřív potvrzené přihlášky bral jako zaplacený
-- (isGuaranteedPaid) a FIFO plateb řadilo běžce podle id místo pořadí přihlášení.
-- Mění jen řádky s created IS NULL, které mají auditní záznam; nic nemaže.
UPDATE `mcvv_prihlaska_radek` r
JOIN (
    SELECT
        CAST(JSON_UNQUOTE(JSON_EXTRACT(`detail`, '$.year')) AS UNSIGNED) AS `y`,
        CAST(JSON_UNQUOTE(JSON_EXTRACT(`detail`, '$.registrationId')) AS UNSIGNED) AS `rid`,
        CONVERT(JSON_UNQUOTE(JSON_EXTRACT(`detail`, '$.runnerId')) USING utf8mb4) COLLATE utf8mb4_unicode_ci AS `bid`,
        MAX(`created_at`) AS `t`
    FROM `mcvv_audit_log`
    WHERE `action` = 'entry.runner_added'
      AND JSON_EXTRACT(`detail`, '$.runnerId') IS NOT NULL
    GROUP BY `y`, `rid`, `bid`
) a ON a.`y` = r.`rok` AND a.`rid` = r.`prihlaska_id` AND a.`bid` = r.`bezec_id`
SET r.`created` = a.`t`
WHERE r.`created` IS NULL;
