import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const modules = {
  imports: ['imports.js', 'createImportsController'],
  documentWorkflow: ['document-workflow.js', 'createDocumentController'],
  photoService: ['photo-service.js', 'createPhotoService'],
  photoResources: ['photo-resources.js', 'createPhotoResources'],
  comparison: ['comparison.js', 'createComparison'],
  documentSession: ['document-session.js', 'createDocumentSession'],
  editing: ['editing.js', 'createEditingController'],
  timetable: ['timetable-core.js', 'createTimetableCore'],
  repository: ['trip-repository.js', 'createTripRepository'],
  currency: ['currency.js', 'createCurrencyPolicy'],
  ledger: ['ledger-domain.js', 'createLedgerDomain'],
  ledgerController: ['ledger.js', 'createLedgerController'],
  clocks: ['trip-clock.js', 'createClocksController'],
  checklist: ['checklist.js', 'createChecklistController'],
  dialogs: ['dialogs.js', 'createDialogs'],
  scheduleEditor: ['schedule-editor.js', 'createScheduleController']
};

// Evaluate the whole source without app HTML, DOM, storage or authentication.
export function loadFactory(name, dependencies = {}, globals = {}) {
  const [file, factory] = modules[name] || [];
  if (!file) throw new Error('Unknown factory: ' + name);
  const source = readFileSync(new URL('../../src/app/' + file, import.meta.url), 'utf8');
  const context = vm.isContext(globals) ? globals : vm.createContext({...globals});
  context.dependencies = dependencies;
  return vm.runInContext(source + '\n' + factory + '(dependencies);', context, {filename:file});
}
