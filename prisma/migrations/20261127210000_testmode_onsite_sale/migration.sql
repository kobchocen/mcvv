-- Testovací režim (MD-50): Pokladna během testu funguje jako v den závodu, ale prodejky jdou do
-- stínového ročníku 9026 (mcvv_sale) a dohlášky do mcvv_test_onsite/mcvv_test_start. Vazba
-- testovací dohlášky na prodejku a její řádek. Jen aditivní, nullable sloupce (bez vazby na ostrá data).
ALTER TABLE `mcvv_test_onsite`
    ADD COLUMN `prodejka_id` INTEGER NULL,
    ADD COLUMN `prodejka_radek_id` INTEGER NULL;

CREATE INDEX `mcvv_test_onsite_test_run_id_prodejka_id_idx` ON `mcvv_test_onsite`(`test_run_id`, `prodejka_id`);
