/** @type {import('@bacons/apple-targets/app.plugin').Config} */
module.exports = {
  type: 'widget',
  name: 'DeliveryActivityWidget',
  // Live Activities (ActivityConfiguration + Dynamic Island) need iOS 16.2+.
  deploymentTarget: '16.2',
  frameworks: ['SwiftUI', 'WidgetKit', 'ActivityKit'],
};
