/**
 * ZenMoney — BackupFileIO
 *
 * Utilidades multiplataforma (Web, iOS, Android) para:
 * - Guardar / descargar archivos de respaldo (.json o .xlsx)
 * - Seleccionar y leer un archivo de respaldo (.json) desde el dispositivo
 */

import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system/legacy';
import { Platform, Share } from 'react-native';

export interface PickedBackupFile {
  name: string;
  content: string;
}

function uint8ArrayToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...Array.from(chunk));
  }
  return btoa(binary);
}

function triggerWebDownload(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Exporta un archivo de texto (JSON) al usuario en Web, Android o iOS.
 * Devuelve un mensaje descriptivo del destino.
 */
export async function saveTextBackupFile(fileName: string, content: string): Promise<string> {
  if (Platform.OS === 'web') {
    const blob = new Blob([content], { type: 'application/json;charset=utf-8' });
    triggerWebDownload(blob, fileName);
    return `Archivo "${fileName}" descargado.`;
  }

  if (Platform.OS === 'android' && FileSystem.StorageAccessFramework) {
    const permissions =
      await FileSystem.StorageAccessFramework.requestDirectoryPermissionsAsync();
    if (permissions.granted) {
      const targetUri = await FileSystem.StorageAccessFramework.createFileAsync(
        permissions.directoryUri,
        fileName,
        'application/json'
      );
      await FileSystem.writeAsStringAsync(targetUri, content, {
        encoding: FileSystem.EncodingType.UTF8,
      });
      return `Respaldo guardado en la carpeta seleccionada (${fileName}).`;
    }
  }

  const baseDir = FileSystem.documentDirectory || FileSystem.cacheDirectory;
  if (!baseDir) {
    throw new Error('No se encontró un directorio disponible para guardar el archivo.');
  }
  const fileUri = `${baseDir}${fileName}`;
  await FileSystem.writeAsStringAsync(fileUri, content, {
    encoding: FileSystem.EncodingType.UTF8,
  });

  await Share.share({
    title: fileName,
    url: fileUri,
    message: Platform.OS === 'android' ? content : undefined,
  });
  return `Respaldo listo para compartir o guardar (${fileName}).`;
}

/**
 * Exporta un archivo binario (Excel .xlsx) al usuario en Web, Android o iOS.
 */
export async function saveBinaryExcelFile(fileName: string, bytes: Uint8Array): Promise<string> {
  if (Platform.OS === 'web') {
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    const blob = new Blob([copy.buffer], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    triggerWebDownload(blob, fileName);
    return `Archivo "${fileName}" descargado.`;
  }

  const base64 = uint8ArrayToBase64(bytes);

  if (Platform.OS === 'android' && FileSystem.StorageAccessFramework) {
    const permissions =
      await FileSystem.StorageAccessFramework.requestDirectoryPermissionsAsync();
    if (permissions.granted) {
      const targetUri = await FileSystem.StorageAccessFramework.createFileAsync(
        permissions.directoryUri,
        fileName,
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      );
      await FileSystem.writeAsStringAsync(targetUri, base64, {
        encoding: FileSystem.EncodingType.Base64,
      });
      return `Excel guardado en la carpeta seleccionada (${fileName}).`;
    }
  }

  const baseDir = FileSystem.documentDirectory || FileSystem.cacheDirectory;
  if (!baseDir) {
    throw new Error('No se encontró un directorio disponible para guardar el archivo.');
  }
  const fileUri = `${baseDir}${fileName}`;
  await FileSystem.writeAsStringAsync(fileUri, base64, {
    encoding: FileSystem.EncodingType.Base64,
  });

  await Share.share({
    title: fileName,
    url: fileUri,
  });
  return `Archivo Excel generado (${fileName}).`;
}

/**
 * Abre el selector de documentos para elegir un respaldo JSON y lee su contenido UTF-8.
 */
export async function pickJsonBackupFile(): Promise<PickedBackupFile | null> {
  const result = await DocumentPicker.getDocumentAsync({
    type: ['application/json', 'text/plain', '*/*'],
    copyToCacheDirectory: true,
    multiple: false,
  });

  if (result.canceled || !result.assets || result.assets.length === 0) {
    return null;
  }

  const asset = result.assets[0];
  const fileName = asset.name || 'zenmoney-backup.json';

  if (Platform.OS === 'web') {
    const response = await fetch(asset.uri);
    const content = await response.text();
    return { name: fileName, content };
  }

  try {
    const content = await FileSystem.readAsStringAsync(asset.uri, {
      encoding: FileSystem.EncodingType.UTF8,
    });
    return { name: fileName, content };
  } catch {
    const response = await fetch(asset.uri);
    const content = await response.text();
    return { name: fileName, content };
  }
}
