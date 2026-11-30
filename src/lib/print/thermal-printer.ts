/**
 * Záložní tisk ESC/POS (MD-49 bod 24): Web Bluetooth (Cashino 58 mm), WebUSB
 * (Epson TM-T20, 80 mm) a záložně window.print. Jen v prohlížeči.
 */
import {
  buildEscPos,
  CASHINO_BLE_SERVICES,
  EPSON_USB_PRODUCT_IDS,
  EPSON_USB_VENDOR_ID,
  formatFinishPrintLines,
  type FinishPrintDocument,
  type ThermalWidthMm,
} from "@/lib/print/escpos-core";

export type ThermalTransport = "bluetooth" | "usb" | "browser";

export type ThermalPrintRequest = {
  doc: FinishPrintDocument;
  width: ThermalWidthMm;
  transport: ThermalTransport;
};

const CHUNK = 512;

function asBuffer(bytes: Uint8Array): BufferSource {
  const copy = new Uint8Array(bytes);
  return copy.buffer;
}

async function writeChunks(
  write: (chunk: Uint8Array) => Promise<void>,
  bytes: Uint8Array,
): Promise<void> {
  for (let offset = 0; offset < bytes.length; offset += CHUNK) {
    await write(bytes.subarray(offset, offset + CHUNK));
  }
}

async function pickWritableCharacteristic(
  server: BluetoothRemoteGATTServer,
): Promise<BluetoothRemoteGATTCharacteristic> {
  const wanted = new Set(CASHINO_BLE_SERVICES.map((id) => id.toLowerCase()));
  const services = await server.getPrimaryServices();
  const ordered = [
    ...services.filter((service) => wanted.has(service.uuid.toLowerCase())),
    ...services.filter((service) => !wanted.has(service.uuid.toLowerCase())),
  ];
  for (const service of ordered) {
    const characteristics = await service.getCharacteristics();
    const writable = characteristics.find((item) => {
      const props = item.properties;
      return props.writeWithoutResponse || props.write;
    });
    if (writable) return writable;
  }
  throw new Error("bluetooth-characteristic");
}

function errorName(cause: unknown): string {
  return cause && typeof cause === "object" && "name" in cause ? String(cause.name) : "";
}

/** Dialog zrušen, Permissions-Policy / oprávnění, nebo původní chyba. */
function throwRequestAccessError(cause: unknown, cancelled: string, blocked: string): never {
  const name = errorName(cause);
  if (name === "NotFoundError") throw new Error(cancelled);
  if (name === "SecurityError" || name === "NotAllowedError") throw new Error(blocked);
  throw cause;
}

export async function printViaBluetooth(bytes: Uint8Array): Promise<void> {
  if (!navigator.bluetooth) throw new Error("bluetooth-unsupported");
  let device: BluetoothDevice;
  try {
    device = await navigator.bluetooth.requestDevice({
      acceptAllDevices: true,
      optionalServices: [...CASHINO_BLE_SERVICES],
    });
  } catch (cause) {
    throwRequestAccessError(cause, "bluetooth-cancelled", "bluetooth-blocked");
  }
  const server = await device.gatt?.connect();
  if (!server) throw new Error("bluetooth-connect");
  const characteristic = await pickWritableCharacteristic(server);
  const withoutResponse = characteristic.properties.writeWithoutResponse;
  await writeChunks(async (chunk) => {
    if (withoutResponse) await characteristic.writeValueWithoutResponse(asBuffer(chunk));
    else await characteristic.writeValueWithResponse(asBuffer(chunk));
  }, bytes);
}

function isEpsonInterface(iface: USBInterface): boolean {
  return iface.alternates.some((alt) => alt.endpoints.some((end) => end.direction === "out"));
}

export async function printViaUsb(bytes: Uint8Array): Promise<void> {
  if (!navigator.usb) throw new Error("usb-unsupported");
  const filters = EPSON_USB_PRODUCT_IDS.map((productId) => ({
    vendorId: EPSON_USB_VENDOR_ID,
    productId,
  }));
  let device: USBDevice;
  try {
    device = await navigator.usb.requestDevice({ filters });
  } catch (cause) {
    throwRequestAccessError(cause, "usb-cancelled", "usb-blocked");
  }
  await device.open();
  if (device.configuration === null) await device.selectConfiguration(1);
  const iface = device.configuration?.interfaces.find(isEpsonInterface);
  if (!iface) throw new Error("usb-interface");
  await device.claimInterface(iface.interfaceNumber);
  const endpoint = iface.alternates[0]?.endpoints.find((end) => end.direction === "out");
  if (!endpoint) throw new Error("usb-endpoint");
  try {
    await writeChunks(async (chunk) => {
      await device.transferOut(endpoint.endpointNumber, asBuffer(chunk));
    }, bytes);
  } finally {
    try {
      await device.releaseInterface(iface.interfaceNumber);
    } catch {
      /* ignore */
    }
    await device.close();
  }
}

/** window.print: skrytý blok s třídou podle šířky (CSS @page 58 / 80 mm). */
export function printViaBrowser(doc: FinishPrintDocument, width: ThermalWidthMm): void {
  const root = document.createElement("div");
  root.className = `mcvv-thermal-print mcvv-thermal-print--${width}`;
  const lines = formatFinishPrintLines(doc, width);
  root.replaceChildren(
    ...lines.map((line) => {
      const p = document.createElement("p");
      p.textContent = line || "\u00a0";
      return p;
    }),
  );
  const previous = document.querySelectorAll(".mcvv-thermal-print");
  previous.forEach((node) => node.remove());
  document.body.append(root);
  const cleanup = () => {
    root.remove();
    window.removeEventListener("afterprint", cleanup);
  };
  window.addEventListener("afterprint", cleanup);
  window.print();
}

export async function printFinishBackup(request: ThermalPrintRequest): Promise<void> {
  const lines = formatFinishPrintLines(request.doc, request.width);
  if (request.transport === "browser") {
    printViaBrowser(request.doc, request.width);
    return;
  }
  const bytes = buildEscPos(lines);
  if (request.transport === "bluetooth") {
    await printViaBluetooth(bytes);
    return;
  }
  await printViaUsb(bytes);
}
