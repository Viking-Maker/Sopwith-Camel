import { diagnosticsFixtures } from './fixtures'

const fixture = new URLSearchParams(location.search).get('fixture')
if (fixture && Object.prototype.hasOwnProperty.call(diagnosticsFixtures, fixture)) {
  void import('../ui/diagnostics/preview')
} else {
  void import('./integration')
}
