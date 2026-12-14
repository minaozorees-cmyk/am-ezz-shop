// هوية الجهاز المربوط (جهاز بائع). تُحفظ محلياً؛ السر لا يُعرض أبداً.
const K_ID = 'am_device_id'
const K_SECRET = 'am_device_secret'
const K_NAME = 'am_device_name'

function get(k: string): string | null {
  try {
    return localStorage.getItem(k) || null
  } catch {
    return null
  }
}

export type LinkedDevice = { id: string; secret: string; name: string | null }

export function getDevice(): LinkedDevice | null {
  const id = get(K_ID)
  const secret = get(K_SECRET)
  return id && secret ? { id, secret, name: get(K_NAME) } : null
}

export function saveDevice(id: string, secret: string, name: string | null) {
  try {
    localStorage.setItem(K_ID, id)
    localStorage.setItem(K_SECRET, secret)
    if (name) localStorage.setItem(K_NAME, name)
    else localStorage.removeItem(K_NAME)
  } catch {
    /* تجاهل */
  }
}

export function clearDevice() {
  try {
    localStorage.removeItem(K_ID)
    localStorage.removeItem(K_SECRET)
    localStorage.removeItem(K_NAME)
  } catch {
    /* تجاهل */
  }
}
