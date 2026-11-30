/**
 * Spojení pro průběžný tisk, která zůstávají otevřená: Web Serial (COM port – Bluetooth
 * SPP tiskárna ve Windows i USB-serial, výchozí), Web Bluetooth (BLE GATT) a WebUSB
 * (Epson 80 mm). Bez `prompt` se připojí jen k dříve povolenému zařízení (bez dialogu).
 * `nav` se dá podstrčit (testy s mockem).
 */
import { CASHINO_BLE_SERVICES, EPSON_USB_PRODUCT_IDS, EPSON_USB_VENDOR_ID } from "./escpos-core";
import {
  LivePrintError,
  type LivePrintConnection,
  type LivePrintErrorCode,
} from "./live-print-runner";
import type { LivePrintBaud, LivePrintTransport } from "./live-print-core";

type Nav = Pick<Navigator, "serial" | "bluetooth" | "usb">;

function errorName(cause: unknown): string {
  return cause && typeof cause === "object" && "name" in cause ? String(cause.name) : "";
}

/** Dialog zrušen, Permissions-Policy / oprávnění, nebo jiná chyba otevření. */
function requestAccessError(
  cause: unknown,
  cancelled: LivePrintErrorCode,
  blocked: LivePrintErrorCode,
  other: LivePrintErrorCode,
): LivePrintError {
  const name = errorName(cause);
  if (name === "NotFoundError") return new LivePrintError(cancelled);
  if (name === "SecurityError" || name === "NotAllowedError") return new LivePrintError(blocked);
  return new LivePrintError(other);
}

export const SERIAL_INFO_KEY = "mcvv.finishPrint.serialPort";

type Store = Pick<Storage, "getItem" | "setItem"> & Partial<Pick<Storage, "removeItem">>;

function sameInfo(a: SerialPortInfo, b: SerialPortInfo): boolean {
  return (
    a.usbVendorId === b.usbVendorId &&
    a.usbProductId === b.usbProductId &&
    String(a.bluetoothServiceClassId ?? "") === String(b.bluetoothServiceClassId ?? "")
  );
}

/** Dříve povolený port: podle uloženého getInfo(), jinak jediný povolený. */
export function pickSavedSerialPort(
  ports: readonly SerialPort[],
  saved: SerialPortInfo | null,
): SerialPort | null {
  if (ports.length === 0) return null;
  if (saved) {
    const match = ports.filter((port) => sameInfo(port.getInfo(), saved));
    if (match.length >= 1) return match[match.length - 1];
  }
  return ports.length === 1 ? ports[0] : null;
}

/** Popis z getInfo(): USB vid:pid, Bluetooth SPP, nebo null, když prohlížeč nic neřekne. */
export function serialPortLabel(info: SerialPortInfo | null | undefined): string | null {
  if (!info) return null;
  if (info.usbVendorId != null || info.usbProductId != null) {
    const hex = (n: number | undefined) =>
      n == null ? "????" : n.toString(16).toUpperCase().padStart(4, "0");
    return `USB ${hex(info.usbVendorId)}:${hex(info.usbProductId)}`;
  }
  if (info.bluetoothServiceClassId != null && String(info.bluetoothServiceClassId) !== "") {
    return `Bluetooth SPP (${info.bluetoothServiceClassId})`;
  }
  return null;
}

export function readSavedSerialInfo(store: Store | null): SerialPortInfo | null {
  try {
    return JSON.parse(store?.getItem(SERIAL_INFO_KEY) ?? "null") as SerialPortInfo | null;
  } catch {
    return null;
  }
}

/**
 * Vždy otevře systémový výběr portu (`requestPort`). Musí se volat jako první await
 * z kliknutí obsluhy – jinak Chrome dialog neukáže (user gesture).
 */
export async function requestSerialPort(nav: Nav): Promise<SerialPort> {
  const serial = nav.serial;
  if (!serial) throw new LivePrintError("serial-unsupported");
  try {
    return await serial.requestPort();
  } catch (cause) {
    throw requestAccessError(cause, "serial-cancelled", "serial-blocked", "serial-open");
  }
}

/** Zavře port a odejme oprávnění (`forget`), ať ho obsluha může vybrat znovu. */
export async function forgetSerialPort(port: SerialPort, store: Store | null): Promise<void> {
  try {
    await port.close();
  } catch {
    /* už zavřený */
  }
  if (typeof port.forget === "function") await port.forget();
  try {
    store?.removeItem?.(SERIAL_INFO_KEY);
  } catch {
    /* ignore */
  }
}

export async function connectSerial(
  nav: Nav,
  baud: LivePrintBaud,
  prompt: boolean,
  store: Store | null,
  chosen: SerialPort | null = null,
): Promise<LivePrintConnection> {
  const serial = nav.serial;
  if (!serial) throw new LivePrintError("serial-unsupported");
  let port: SerialPort | null = chosen;
  if (!port) {
    if (prompt) {
      port = await requestSerialPort(nav);
    } else {
      port = pickSavedSerialPort(await serial.getPorts(), readSavedSerialInfo(store));
      if (!port) throw new LivePrintError("no-saved-device");
    }
  }
  try {
    await port.open({ baudRate: baud });
  } catch (cause) {
    // InvalidStateError = port už je otevřený (tato stránka) – použít; jinak obsazený/špatný
    if (errorName(cause) !== "InvalidStateError" || !port.writable) {
      throw new LivePrintError("serial-open");
    }
  }
  if (!port.writable) throw new LivePrintError("serial-closed");
  try {
    store?.setItem(SERIAL_INFO_KEY, JSON.stringify(port.getInfo()));
  } catch {
    /* plné úložiště – port se jen nenabídne automaticky */
  }
  const writer = port.writable.getWriter();
  const opened = port;
  const lost: (() => void)[] = [];
  const onDisconnect = (event: { target: unknown }) => {
    if (event.target === opened) lost.forEach((fn) => fn());
  };
  serial.addEventListener("disconnect", onDisconnect);
  return {
    label: (() => {
      const detail = serialPortLabel(opened.getInfo());
      return detail ? `COM ${baud} Bd · ${detail}` : `COM ${baud} Bd`;
    })(),
    write: async (bytes) => {
      await writer.ready;
      await writer.write(bytes);
    },
    close: async () => {
      serial.removeEventListener("disconnect", onDisconnect);
      try {
        writer.releaseLock();
      } catch {
        /* ignore */
      }
      await opened.close().catch(() => undefined);
    },
    onLost: (fn) => lost.push(fn),
  };
}

const BLE_CHUNK = 100;

export async function connectBluetooth(nav: Nav, prompt: boolean): Promise<LivePrintConnection> {
  const bluetooth = nav.bluetooth;
  if (!bluetooth) throw new LivePrintError("bluetooth-unsupported");
  let device: BluetoothDevice | undefined;
  if (prompt) {
    try {
      device = await bluetooth.requestDevice({
        acceptAllDevices: true,
        optionalServices: [...CASHINO_BLE_SERVICES],
      });
    } catch (cause) {
      throw requestAccessError(
        cause,
        "bluetooth-cancelled",
        "bluetooth-blocked",
        "bluetooth-connect",
      );
    }
  } else {
    const known = (await bluetooth.getDevices?.()) ?? [];
    device = known[0];
    if (!device) throw new LivePrintError("no-saved-device");
  }
  const server = await device.gatt?.connect().catch(() => undefined);
  if (!server) throw new LivePrintError("bluetooth-connect");
  const wanted = new Set(CASHINO_BLE_SERVICES.map((id) => id.toLowerCase()));
  const services = await server.getPrimaryServices();
  let characteristic: BluetoothRemoteGATTCharacteristic | undefined;
  for (const service of [
    ...services.filter((s) => wanted.has(s.uuid.toLowerCase())),
    ...services.filter((s) => !wanted.has(s.uuid.toLowerCase())),
  ]) {
    characteristic = (await service.getCharacteristics()).find(
      (item) => item.properties.writeWithoutResponse || item.properties.write,
    );
    if (characteristic) break;
  }
  if (!characteristic) throw new LivePrintError("bluetooth-characteristic");
  const target = characteristic;
  const lost: (() => void)[] = [];
  device.addEventListener?.("gattserverdisconnected", () => lost.forEach((fn) => fn()));
  const opened = device;
  return {
    label: device.name ? `BT ${device.name}` : "Bluetooth",
    write: async (bytes) => {
      for (let offset = 0; offset < bytes.length; offset += BLE_CHUNK) {
        const chunk = new Uint8Array(bytes.subarray(offset, offset + BLE_CHUNK)).buffer;
        if (target.properties.writeWithoutResponse) await target.writeValueWithoutResponse(chunk);
        else await target.writeValueWithResponse(chunk);
      }
    },
    close: async () => opened.gatt?.disconnect?.(),
    onLost: (fn) => lost.push(fn),
  };
}

export async function connectUsb(nav: Nav, prompt: boolean): Promise<LivePrintConnection> {
  const usb = nav.usb;
  if (!usb) throw new LivePrintError("usb-unsupported");
  let device: USBDevice | undefined;
  if (prompt) {
    try {
      device = await usb.requestDevice({
        filters: EPSON_USB_PRODUCT_IDS.map((productId) => ({
          vendorId: EPSON_USB_VENDOR_ID,
          productId,
        })),
      });
    } catch (cause) {
      throw requestAccessError(cause, "usb-cancelled", "usb-blocked", "usb-open");
    }
  } else {
    device = ((await usb.getDevices?.()) ?? [])[0];
    if (!device) throw new LivePrintError("no-saved-device");
  }
  try {
    await device.open();
    if (device.configuration === null) await device.selectConfiguration(1);
  } catch {
    throw new LivePrintError("usb-open");
  }
  const iface = device.configuration?.interfaces.find((item) =>
    item.alternates.some((alt) => alt.endpoints.some((end) => end.direction === "out")),
  );
  if (!iface) throw new LivePrintError("usb-interface");
  await device.claimInterface(iface.interfaceNumber).catch(() => {
    throw new LivePrintError("usb-open");
  });
  const endpoint = iface.alternates[0]?.endpoints.find((end) => end.direction === "out");
  if (!endpoint) throw new LivePrintError("usb-endpoint");
  const lost: (() => void)[] = [];
  const opened = device;
  usb.addEventListener?.("disconnect", (event) => {
    if (event.device === opened) lost.forEach((fn) => fn());
  });
  return {
    label: device.productName ? `USB ${device.productName}` : "USB",
    write: async (bytes) => {
      await opened.transferOut(endpoint.endpointNumber, new Uint8Array(bytes).buffer);
    },
    close: async () => {
      await opened.releaseInterface(iface.interfaceNumber).catch(() => undefined);
      await opened.close().catch(() => undefined);
    },
    onLost: (fn) => lost.push(fn),
  };
}

export function connectLivePrinter(
  nav: Nav,
  transport: LivePrintTransport,
  baud: LivePrintBaud,
  prompt: boolean,
  store: Store | null,
  chosenSerial: SerialPort | null = null,
): Promise<LivePrintConnection> {
  if (transport === "serial") return connectSerial(nav, baud, prompt, store, chosenSerial);
  if (transport === "bluetooth") return connectBluetooth(nav, prompt);
  return connectUsb(nav, prompt);
}
