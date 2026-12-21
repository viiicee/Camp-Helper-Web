// The key and ciphertext are scoped to this browser origin. Non-extractable
// keys reduce accidental disclosure, but cannot protect against same-origin XSS.
const open = () =>
  new Promise((resolve, reject) => {
    const request = indexedDB.open('camp-helper', 1)
    request.onupgradeneeded = () => request.result.createObjectStore('vault')
    request.onerror = () => reject(request.error)
    request.onsuccess = () => resolve(request.result)
  })
async function transact(mode, action) {
  const db = await open()
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction('vault', mode)
      const req = action(tx.objectStore('vault'))
      tx.oncomplete = () => resolve(req.result)
      tx.onabort = () => reject(tx.error)
    })
  } finally {
    db.close()
  }
}
export async function loadLocal() {
  const entry = await transact('readonly', (s) => s.get('current'))
  if (!entry) return null
  const { key, iv, cipher } = entry
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, cipher)
  const data = JSON.parse(new TextDecoder().decode(plain))
  if (!data.account?.camp?.token) throw Error()
  return data
}
export async function saveLocal(data) {
  const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, [
    'encrypt',
    'decrypt'
  ])
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const cipher = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    new TextEncoder().encode(JSON.stringify(data))
  )
  await transact('readwrite', (s) => s.put({ key, iv, cipher }, 'current'))
}
export const clearLocal = () => transact('readwrite', (s) => s.clear())
