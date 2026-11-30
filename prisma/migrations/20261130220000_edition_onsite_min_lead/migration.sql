-- Minimální odstup startu v pokladně (minuty). Aditivní sloupec;
-- existující ročníky i nové záznamy dostanou výchozích 30.
ALTER TABLE `mcvv_info` ADD COLUMN `na_miste_odstup_min` SMALLINT NOT NULL DEFAULT 30;
