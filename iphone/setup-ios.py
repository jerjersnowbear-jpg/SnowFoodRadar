import pathlib,plistlib,json,subprocess
p=pathlib.Path('ios/App/App/Info.plist')
v=plistlib.loads(p.read_bytes())
v['CFBundleDisplayName']='Crave Radar'
v['NSLocationWhenInUseUsageDescription']='Crave Radar uses your location to show saved restaurants nearby and sort food destinations by distance.'
v['NSLocationAlwaysAndWhenInUseUsageDescription']='Crave Radar uses your location only while you use nearby search in this preview.'
v.pop('UIBackgroundModes',None)
p.write_bytes(plistlib.dumps(v))
# Apple privacy manifest for the file timestamp API used by the Filesystem plugin.
m={'NSPrivacyTracking':False,'NSPrivacyTrackingDomains':[],'NSPrivacyCollectedDataTypes':[],'NSPrivacyAccessedAPITypes':[{'NSPrivacyAccessedAPIType':'NSPrivacyAccessedAPICategoryFileTimestamp','NSPrivacyAccessedAPITypeReasons':['C617.1']}]}
pathlib.Path('ios/App/App/PrivacyInfo.xcprivacy').write_bytes(plistlib.dumps(m))
# Register manifest in generated Xcode project using xcodeproj.
subprocess.run(['ruby','-rxcodeproj','-e',"""p=Xcodeproj::Project.open('ios/App/App.xcodeproj');t=p.targets.find{|x|x.name=='App'};g=p.main_group.find_subpath('App',false);f=g.files.find{|x|x.path=='PrivacyInfo.xcprivacy'}||g.new_file('PrivacyInfo.xcprivacy');t.resources_build_phase.add_file_reference(f,true);t.build_configurations.each{|c|c.build_settings['MARKETING_VERSION']='1.0.0';c.build_settings['CURRENT_PROJECT_VERSION']='1'};p.save"""],check=True)
