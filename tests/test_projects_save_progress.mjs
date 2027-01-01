import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const tick = () => new Promise(resolve => setTimeout(resolve, 0));

function setup() {
  const closed = [];
  const gates = {};
  const gate = name => new Promise((resolve, reject) => { gates[name] = { resolve, reject }; });
  let store;
  const source = readFileSync(new URL('../webui/components/projects/projects-store.js', import.meta.url), 'utf8')
    .replace(/^import\b[\s\S]*?;\r?\n/gm, '')
    .replace('export { store };', '');
  vm.runInContext(source, vm.createContext({
    console: { log() {}, warn() {}, error() {} },
    createStore: (_, model) => { store = model; return model; },
    api: {
      callJsonApi: (_url, data) => data.action === 'update' || data.action === 'list'
        ? gate(data.action)
        : Promise.resolve({ ok: true, data: [] }),
    },
    modals: { closeModal: async path => { closed.push(path); await gate('close'); } },
    notifications: { toastFrontendSuccess() {}, toastFrontendError() {}, NotificationPriority: { NORMAL: 0 } },
    chatsStore: { getSelectedChatId: () => '' },
    modelConfigStore: { refreshSwitcher: async () => {} },
    shortcuts: {},
    showConfirmDialog: async () => false,
  }));
  store.selectedProject = { name: 'demo', title: 'Demo' };
  return { store, closed, gates };
}

test('a saved project keeps Save locked until the modal has closed', async () => {
  const { store, closed, gates } = setup();
  assert.equal(store.saving, false);
  const pending = store.confirmEdit();
  assert.equal(store.saving, true);
  assert.deepEqual(closed, []);
  gates.update.resolve({ ok: true, data: { name: 'demo' } });
  await tick();
  assert.equal(store.saving, true);
  assert.deepEqual(closed, []);
  gates.list.resolve({ ok: true, data: [] });
  await tick();
  assert.equal(store.saving, true);
  gates.close.resolve();
  await pending;
  assert.equal(store.saving, false);
  assert.deepEqual(closed, ['projects/project-edit.html']);
});

test('a failed update keeps Save locked until the save settles', async () => {
  const { store, closed, gates } = setup();
  const pending = store.confirmEdit();
  assert.equal(store.saving, true);
  assert.deepEqual(closed, []);
  gates.update.reject(new Error('offline'));
  await tick();
  assert.equal(store.saving, true);
  gates.list.resolve({ ok: true, data: [] });
  await tick();
  assert.equal(store.saving, true);
  gates.close.resolve();
  await pending;
  assert.equal(store.saving, false);
});
