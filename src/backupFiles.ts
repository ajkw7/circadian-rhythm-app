// Reads and writes backup files through the system file and folder pickers.
import { Directory, File } from 'expo-file-system';
import { MAX_BACKUP_BYTES, backupFileName } from './backup';

// Returns the new file's name, or null if the user closed the folder picker.
export const saveBackupFile = async (contents: string): Promise<string | null> => {
  let directory: Directory;
  try {
    directory = await Directory.pickDirectoryAsync();
  } catch (error) {
    // Unlike the file picker, this one reports closing it as an error.
    if (error instanceof Error && /cancel/i.test(error.message)) return null;
    throw error;
  }
  const file = directory.createFile(backupFileName(), 'application/json');
  file.write(contents);
  if ((await file.text()) !== contents) throw new Error('The backup file is incomplete.');
  return file.name;
};

// Returns the chosen file's text, or null if the user closed the file picker.
export const pickBackupFile = async (): Promise<string | null> => {
  // Not limited to JSON: some file providers give .json files another type.
  const picked = await File.pickFileAsync();
  if (picked.canceled) return null;
  if (picked.result.size > MAX_BACKUP_BYTES) throw new Error('The file is too large to be a backup.');
  return picked.result.text();
};
