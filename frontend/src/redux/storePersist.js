const prefix = 'cm-crm:';
export const localStorageHealthCheck = () => {};
export const storePersist = {
 set: (key, value) => localStorage.setItem(prefix + key, JSON.stringify(value)),
 get: (key) => { try { return JSON.parse(localStorage.getItem(prefix + key)) || false; } catch { return false; } },
 remove: key => localStorage.removeItem(prefix + key),
 getAll: () => Object.fromEntries(Object.keys(localStorage).filter(k=>k.startsWith(prefix)).map(k=>[k.slice(prefix.length),localStorage.getItem(k)])),
 clear: () => Object.keys(localStorage).filter(k=>k.startsWith(prefix)).forEach(k=>localStorage.removeItem(k)),
};
export default storePersist;
