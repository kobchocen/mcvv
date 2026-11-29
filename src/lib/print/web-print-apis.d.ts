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
  gatt?: { connect(): Promise<BluetoothRemoteGATTServer> };
}

interface Bluetooth {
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
  configuration: USBConfiguration | null;
  open(): Promise<void>;
  close(): Promise<void>;
  selectConfiguration(value: number): Promise<void>;
  claimInterface(interfaceNumber: number): Promise<void>;
  releaseInterface(interfaceNumber: number): Promise<void>;
  transferOut(endpointNumber: number, data: BufferSource): Promise<unknown>;
}

interface USB {
  requestDevice(options: {
    filters: { vendorId: number; productId?: number }[];
  }): Promise<USBDevice>;
}

interface Navigator {
  bluetooth?: Bluetooth;
  usb?: USB;
}
