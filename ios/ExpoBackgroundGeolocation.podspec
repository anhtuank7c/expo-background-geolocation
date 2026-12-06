require 'json'

package = JSON.parse(File.read(File.join(__dir__, '..', 'package.json')))

Pod::Spec.new do |s|
  s.name           = 'ExpoBackgroundGeolocation'
  s.version        = package['version']
  s.summary        = package['description']
  s.description    = package['description']
  s.license        = package['license']
  s.author         = package['author'] || 'expo-background-geolocation contributors'
  s.homepage       = package['homepage'] || 'https://github.com/REPLACE_ME/expo-background-geolocation'
  s.platforms      = { :ios => '15.1', :tvos => '15.1' }
  s.swift_version  = '5.9'
  s.source         = { :git => 'https://github.com/REPLACE_ME/expo-background-geolocation.git' }
  s.static_framework = true

  # Pulls in ExpoModulesCore and wires up the Swift module search paths.
  s.dependency 'ExpoModulesCore'

  # sqlite3 for the local queue. Linked rather than vendored: iOS ships it.
  s.libraries = 'sqlite3'

  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'SWIFT_COMPILATION_MODE' => 'wholemodule'
  }

  s.source_files = "**/*.{h,m,mm,swift,hpp,cpp}"
end
