/**
 * ZenMoney — StatementFileReader
 *
 * Lee archivos seleccionados con expo-document-picker (CSV, XLS, XLSX)
 * devolviendo su contenido en Uint8Array tanto en Web como en iOS/Android.
 */

import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system/legacy';
import { Platform } from 'react-native';

export interface PickedStatementFile {
  name: string;
  data: Uint8Array;
}

function base64ToUint8Array(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export async function pickStatementFile(): Promise<PickedStatementFile | null> {
  const result = await DocumentPicker.getDocumentAsync({
    type: [
      'text/csv',
      'text/comma-separated-values',
      'application/vnd.ms-excel',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      '*/*',
    ],
    copyToCacheDirectory: true,
    multiple: false,
  });

  if (result.canceled || !result.assets || result.assets.length === 0) {
    return null;
  }

  const asset = result.assets[0];
  const fileName = asset.name || 'extracto.csv';

  if (Platform.OS === 'web') {
    const response = await fetch(asset.uri);
    const buffer = await response.arrayBuffer();
    return { name: fileName, data: new Uint8Array(buffer) };
  }

  try {
    const base64 = await FileSystem.readAsStringAsync(asset.uri, {
      encoding: FileSystem.EncodingType.Base64,
    });
    return { name: fileName, data: base64ToUint8Array(base64) };
  } catch {
    const response = await fetch(asset.uri);
    const buffer = await response.arrayBuffer();
    return { name: fileName, data: new Uint8Array(buffer) };
  }
}
