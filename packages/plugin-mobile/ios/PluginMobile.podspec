Pod::Spec.new do |s|
  s.name             = 'PluginMobile'
  s.version          = '1.0.0'
  s.summary          = 'What the mobile plugin needs from iOS that no library offers.'
  s.license          = { type: 'Commercial' }
  s.author           = 'Rocketflare'
  s.homepage         = 'https://rocketflare.dev'
  s.platforms        = { ios: '16.4' }
  s.swift_version    = '5.9'
  s.source           = { path: '.' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.source_files = '**/*.swift'
  s.pod_target_xcconfig = { 'DEFINES_MODULE' => 'YES' }
end
