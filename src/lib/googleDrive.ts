export interface DriveFileItem {
  id: string;
  name: string;
  mimeType: string;
  size?: string;
  modifiedTime?: string;
  webViewLink?: string;
}

const DRIVE_FOLDER_NAME = 'Eissa_Aly_Store_Backups';
const DRIVE_FILES_API = 'https://www.googleapis.com/drive/v3/files';
const DRIVE_UPLOAD_API = 'https://www.googleapis.com/upload/drive/v3/files';

export interface DriveApiError extends Error {
  status?: number;
  isInsufficientScope?: boolean;
}

async function parseDriveError(res: Response, fallback: string): Promise<DriveApiError> {
  try {
    const raw = await res.text();
    let msg: string | undefined;
    try {
      const body = JSON.parse(raw) as { error?: { message?: string } };
      msg = body?.error?.message;
    } catch {
      msg = raw || undefined;
    }
    const isInsufficientScope =
      res.status === 403 && /insufficient|scope|ACCESS_TOKEN_SCOPE_INSUFFICIENT/i.test(raw);
    const err = new Error(
      isInsufficientScope
        ? 'صلاحيات جلسة جوجل الحالية لا تشمل Google Drive. اضغط "تسجيل الدخول والربط مع Google Drive" وحدد مربع الموافقة على Google Drive.'
        : msg || fallback,
    ) as DriveApiError;
    err.status = res.status;
    err.isInsufficientScope = isInsufficientScope;
    return err;
  } catch {
    const err = new Error(`${fallback} (${res.status})`) as DriveApiError;
    err.status = res.status;
    return err;
  }
}

export async function ensureAppDriveFolder(accessToken: string): Promise<string> {
  const query = encodeURIComponent(
    `mimeType='application/vnd.google-apps.folder' and name='${DRIVE_FOLDER_NAME}' and trashed=false`,
  );
  const searchRes = await fetch(
    `${DRIVE_FILES_API}?q=${query}&fields=files(id,name)&pageSize=5`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    },
  );
  if (!searchRes.ok) {
    throw await parseDriveError(searchRes, 'تعذر الوصول إلى Google Drive.');
  }
  const searchData = (await searchRes.json()) as { files?: Array<{ id?: string }> };
  const existingId = searchData.files?.[0]?.id;
  if (existingId) return existingId;

  const createRes = await fetch(`${DRIVE_FILES_API}?fields=id`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      name: DRIVE_FOLDER_NAME,
      mimeType: 'application/vnd.google-apps.folder',
    }),
  });
  if (!createRes.ok) {
    throw await parseDriveError(createRes, 'تعذر إنشاء مجلد النسخ الاحتياطي في Google Drive.');
  }
  const created = (await createRes.json()) as { id: string };
  return created.id;
}

export async function listAppDriveFiles(accessToken: string): Promise<DriveFileItem[]> {
  const query = encodeURIComponent(
    `trashed=false and mimeType!='application/vnd.google-apps.folder'`,
  );
  const res = await fetch(
    `${DRIVE_FILES_API}?q=${query}&orderBy=modifiedTime desc&pageSize=40&fields=files(id,name,mimeType,size,modifiedTime,webViewLink)`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    },
  );
  if (!res.ok) {
    throw await parseDriveError(res, 'تعذر جلب قائمة الملفات من Google Drive.');
  }
  const data = (await res.json()) as { files?: DriveFileItem[] };
  return Array.isArray(data.files) ? data.files : [];
}

export async function uploadBlobToDrive(params: {
  accessToken: string;
  fileName: string;
  blob: Blob;
  mimeType: string;
  folderId?: string;
}): Promise<DriveFileItem> {
  const folderId = params.folderId || (await ensureAppDriveFolder(params.accessToken));
  const boundary = `eissa_drive_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

  const metadataPart = JSON.stringify({
    name: params.fileName,
    mimeType: params.mimeType,
    parents: [folderId],
  });

  const body = new Blob(
    [
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n`,
      metadataPart,
      `\r\n--${boundary}\r\nContent-Type: ${params.mimeType}\r\n\r\n`,
      params.blob,
      `\r\n--${boundary}--`,
    ],
    { type: `multipart/related; boundary=${boundary}` },
  );

  const res = await fetch(
    `${DRIVE_UPLOAD_API}?uploadType=multipart&fields=id,name,mimeType,size,modifiedTime,webViewLink`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${params.accessToken}`,
      },
      body,
    },
  );

  if (!res.ok) {
    throw await parseDriveError(res, `تعذر رفع الملف (${params.fileName}) إلى Google Drive.`);
  }
  return (await res.json()) as DriveFileItem;
}

export async function downloadDriveFile(accessToken: string, fileId: string): Promise<Blob> {
  const res = await fetch(`${DRIVE_FILES_API}/${encodeURIComponent(fileId)}?alt=media`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) {
    throw await parseDriveError(res, 'تعذر تنزيل الملف من Google Drive.');
  }
  return res.blob();
}

export async function deleteDriveFile(accessToken: string, fileId: string): Promise<void> {
  const res = await fetch(`${DRIVE_FILES_API}/${encodeURIComponent(fileId)}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok && res.status !== 204) {
    throw await parseDriveError(res, 'تعذر حذف الملف من Google Drive.');
  }
}
