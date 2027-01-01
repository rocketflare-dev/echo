Pod::Spec.new do |s|
  s.name            = 'Push'
  s.version         = '1.0.0'
  s.summary         = 'Echo’s notifications on an iPhone, which Apple passes on and cannot read.'
  s.license         = 'UNLICENSED'
  s.author          = 'Rocketflare'
  s.homepage        = 'https://echo.rocketflare.dev'
  s.platforms       = { ios: '16.4' }
  s.source          = { git: '' }
  s.static_framework = true
  s.swift_version   = '5.9'
  s.dependency 'ExpoModulesCore'
  # `extension/` is a target of its own, made by `plugins/with-push-extension.ts`, which takes `shared/` too.
  s.source_files    = '*.swift', 'shared/*.swift'
end
