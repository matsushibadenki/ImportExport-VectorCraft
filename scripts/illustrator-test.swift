import AppKit
import Foundation
guard CommandLine.arguments.count == 2, let app = NSRunningApplication.runningApplications(withBundleIdentifier: "com.adobe.illustrator").first else { fatalError("Open Illustrator first") }
let script = URL(fileURLWithPath: CommandLine.arguments[1]).path
let target = NSAppleEventDescriptor(processIdentifier: app.processIdentifier)
let event = NSAppleEventDescriptor(eventClass: 0x6d697363, eventID: 0x446a784d, targetDescriptor:target, returnID: -1, transactionID: 0)
let path = String(data:try JSONEncoder().encode(script),encoding:.utf8)!
event.setParam(NSAppleEventDescriptor(string:"$.evalFile(new File(\(path)))"),forKeyword:keyDirectObject)
do {
  let configured = ProcessInfo.processInfo.environment["VECTORCRAFT_AI_TEST_TIMEOUT"].flatMap(Double.init)
  let timeout = configured.map { min(max($0, 1), 300) } ?? 60
  let reply = try event.sendEvent(options:[.waitForReply,.neverInteract],timeout:timeout)
  guard let result=reply.paramDescriptor(forKeyword:keyDirectObject)?.stringValue else {print(reply);exit(1)}
  print(result)
} catch {print(error);exit(1)}
