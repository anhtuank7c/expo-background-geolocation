Pod::Spec.new do |s|
  s.name           = 'LiveActivityModule'
  s.version        = '1.0.0'
  s.summary        = 'Controls the delivery Live Activity via ActivityKit.'
  s.description    = 'Local Expo module exposing start/update/end of the iOS Live Activity to JS.'
  s.author         = 'food-delivery example'
  s.homepage       = 'https://docs.expo.dev/modules/'
  s.license        = { :type => 'MIT' }
  s.platforms      = { :ios => '15.1' }
  s.source         = { :git => '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'

  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'SWIFT_COMPILATION_MODE' => 'wholemodule'
  }

  s.source_files = '**/*.{h,m,mm,swift,hpp,cpp}'
end
