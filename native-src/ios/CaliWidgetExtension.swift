import WidgetKit
import SwiftUI

struct CaliWidgetEntry: TimelineEntry {
    let date: Date
    let headline: String
}

struct CaliWidgetProvider: TimelineProvider {
    func placeholder(in context: Context) -> CaliWidgetEntry {
        CaliWidgetEntry(date: Date(), headline: "Cali is ready.")
    }
    func getSnapshot(in context: Context, completion: @escaping (CaliWidgetEntry) -> Void) {
        completion(CaliWidgetEntry(date: Date(), headline: "Tap for Voice, Chat, or Camera"))
    }
    func getTimeline(in context: Context, completion: @escaping (Timeline<CaliWidgetEntry>) -> Void) {
        let entry = CaliWidgetEntry(date: Date(), headline: "Cali Personal Assistant")
        completion(Timeline(entries: [entry], policy: .after(Date().addingTimeInterval(3600))))
    }
}

struct CaliWidgetView: View {
    var entry: CaliWidgetProvider.Entry
    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack {
                Text("Cali").font(.headline).foregroundColor(.white)
                Spacer()
                Text("v1.4.0").font(.caption2).foregroundColor(.white.opacity(0.65))
            }
            Text(entry.headline).font(.subheadline).foregroundColor(.white.opacity(0.85)).lineLimit(2)
            HStack(spacing: 8) {
                Link("Chat", destination: URL(string: "cali://chat")!)
                    .font(.caption.bold()).padding(.horizontal, 12).padding(.vertical, 6)
                    .background(Color(red: 0.36, green: 0.27, blue: 0.78)).foregroundColor(.white).cornerRadius(14)
                Link("Voice", destination: URL(string: "cali://voice-overlay")!)
                    .font(.caption.bold()).padding(.horizontal, 12).padding(.vertical, 6)
                    .background(Color.white.opacity(0.14)).foregroundColor(.white).cornerRadius(14)
                Link("Camera", destination: URL(string: "cali://sight")!)
                    .font(.caption.bold()).padding(.horizontal, 12).padding(.vertical, 6)
                    .background(Color.white.opacity(0.14)).foregroundColor(.white).cornerRadius(14)
            }
        }
        .padding()
        .background(Color(red: 0.05, green: 0.05, blue: 0.08))
    }
}
