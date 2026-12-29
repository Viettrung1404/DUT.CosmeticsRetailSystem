export function readPermissions(): string[] | null {
  try {
    const token = localStorage.getItem('glowup_access_token')
    if (!token) return null
    const payload = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')))
    return Array.isArray(payload.permissionCodes) ? payload.permissionCodes : null
  } catch {
    return null
  }
}

// null = không đọc được quyền → không ẩn gì, để backend tự chặn
export function canAccess(granted: string[] | null, required?: string[]) {
  if (!required || required.length === 0 || granted === null) return true
  return required.some((code) => granted.includes(code))
}

export function readPref(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

export function writePref(key: string, value: string) {
  try {
    localStorage.setItem(key, value)
  } catch {
    // trình duyệt chặn lưu trữ: bỏ qua, giao diện vẫn chạy
  }
}
