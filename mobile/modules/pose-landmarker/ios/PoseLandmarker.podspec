Pod::Spec.new do |s|
  s.name           = 'PoseLandmarker'
  s.version        = '1.0.0'
  s.summary        = 'On-device MediaPipe pose detection for saved workout videos'
  s.description    = 'Decodes a local workout video and writes pose landmarks as NDJSON'
  s.license        = 'MIT'
  s.author         = 'DragonSense'
  s.homepage       = 'https://github.com/LaurenSmi/dragonsense'
  s.platforms      = { :ios => '16.4' }
  s.swift_version  = '5.9'
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'
  # Newest MediaPipeTasksVision release on CocoaPods trunk as of 2026-11-11.
  # The app stays on CocoaPods. Do not resolve a newer pod until it is checked.
  s.dependency 'MediaPipeTasksVision', '1.0.1'

  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'SWIFT_COMPILATION_MODE' => 'wholemodule'
  }

  s.source_files = '**/*.{h,m,swift}'
  s.resources = ['../assets/pose_landmarker_full.task']
end
