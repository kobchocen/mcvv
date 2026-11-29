/**
 * Minimální typování Web Bluetooth a WebUSB pro záložní tisk (MD-49 bod 24).
 * Prohlížeče typ v lib.dom ještě nemají jednotně.
 */
interface BluetoothRemoteGATTCharacteristic {
  properties: { writeWithoutResponse: boolean; write: boolean };
  writeValueWithoutResponse(data: BufferSource): Promise<void>;
  writeValueWithResponse(data: BufferSource): Promise<void>;
}

interface BluetoothRemoteGATTService {
  uuid: string;
  getCharacteristics(): Promise<BluetoothRemoteGATTCharacteristic[]>;
}

interface BluetoothRemoteGATTServer {
  getPrimaryServices(): Promise<BluetoothRemoteGATTService[]>;
}

interface BluetoothDevice {
  id?: string;
  name?: string;
  gatt?: {
    connected?: boolean;
    connect(): Promise<BluetoothRemoteGATTServer>;
    disconnect?(): void;
  };
  addEventListener?(type: "gattserverdisconnected", listener: () => void): void;
}

interface Bluetooth {
  /** Chrome: dříve povolená zařízení (bez dialogu); jen s příznakem, proto volitelné. */
  getDevices?(): Promise<BluetoothDevice[]>;
  requestDevice(options: {
    acceptAllDevices?: boolean;
    optionalServices?: string[];
  }): Promise<BluetoothDevice>;
}

interface USBEndpoint {
  direction: string;
  endpointNumber: number;
}

interface USBAlternateInterface {
  endpoints: USBEndpoint[];
}

interface USBInterface {
  interfaceNumber: number;
  alternates: USBAlternateInterface[];
}

interface USBConfiguration {
  interfaces: USBInterface[];
}

interface USBDevice {
  productName?: string;
  configuration: USBConfiguration | null;
  open(): Promise<void>;
  close(): Promise<void>;
  selectConfiguration(value: number): Promise<void>;
  claimInterface(interfaceNumber: number): Promise<void>;
  releaseInterface(interfaceNumber: number): Promise<void>;
  transferOut(endpointNumber: number, data: BufferSource): Promise<unknown>;
}

interface USB {
  getDevices?(): Promise<USBDevice[]>;
  addEventListener?(type: "disconnect", listener: (event: { device: USBDevice }) => void): void;
  requestDevice(options: {
    filters: { vendorId: number; productId?: number }[];
  }): Promise<USBDevice>;
}

/** Web Serial (Chrome/Edge na PC): BT tiskárna na COM portu (SPP) i USB-serial. */
interface SerialPortInfo {
  usbVendorId?: number;
  usbProductId?: number;
  bluetoothServiceClassId?: number | string;
}

interface SerialPort {
  readonly writable: WritableStream<Uint8Array> | null;
  getInfo(): SerialPortInfo;
  open(options: { baudRate: number }): Promise<void>;
  close(): Promise<void>;
  /** Chrome 103+: odejme oprávnění k portu, aby šel znovu vybrat v dialogu. */
  forget?(): Promise<void>;
}

interface Serial {
  getPorts(): Promise<SerialPort[]>;
  requestPort(options?: { filters?: SerialPortInfo[] }): Promise<SerialPort>;
  addEventListener(type: "disconnect", listener: (event: { target: unknown }) => void): void;
  removeEventListener(type: "disconnect", listener: (event: { target: unknown }) => void): void;
}

interface Navigator {
  bluetooth?: Bluetooth;
  usb?: USB;
  serial?: Serial;
}
