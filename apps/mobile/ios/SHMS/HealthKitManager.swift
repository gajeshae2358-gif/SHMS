import Foundation
import HealthKit

@objc(SHMSHealthKitManager)
public class HealthKitManager: NSObject {
    private let healthStore = HKHealthStore()

    @objc public static func requiresMainQueueSetup() -> Bool {
        return false
    }

    @objc public func isAvailable(_ resolve: @escaping RCTPromiseResolveBlock, rejecter reject: @escaping RCTPromiseRejectBlock) {
        resolve(HKHealthStore.isHealthDataAvailable())
    }

    @objc public func requestPermissions(_ resolve: @escaping RCTPromiseResolveBlock, rejecter reject: @escaping RCTPromiseRejectBlock) {
        guard HKHealthStore.isHealthDataAvailable() else {
            reject("UNAVAILABLE", "Apple HealthKit is not available on this iOS device.", nil)
            return
        }

        var typesToRead = Set<HKObjectType>()
        if let hrType = HKQuantityType.quantityType(forIdentifier: .heartRate) { typesToRead.insert(hrType) }
        if let spo2Type = HKQuantityType.quantityType(forIdentifier: .oxygenSaturation) { typesToRead.insert(spo2Type) }
        if let bpSysType = HKQuantityType.quantityType(forIdentifier: .bloodPressureSystolic) { typesToRead.insert(bpSysType) }
        if let bpDiaType = HKQuantityType.quantityType(forIdentifier: .bloodPressureDiastolic) { typesToRead.insert(bpDiaType) }
        if let bgType = HKQuantityType.quantityType(forIdentifier: .bloodGlucose) { typesToRead.insert(bgType) }
        if let tempType = HKQuantityType.quantityType(forIdentifier: .bodyTemperature) { typesToRead.insert(tempType) }
        if let stepsType = HKQuantityType.quantityType(forIdentifier: .stepCount) { typesToRead.insert(stepsType) }

        healthStore.requestAuthorization(toShare: nil, read: typesToRead) { success, error in
            if let err = error {
                reject("AUTH_FAILED", err.localizedDescription, err)
            } else {
                resolve(success)
            }
        }
    }

    @objc public func queryHeartRateSamples(_ startDateStr: String, endDateStr: String, resolver resolve: @escaping RCTPromiseResolveBlock, rejecter reject: @escaping RCTPromiseRejectBlock) {
        let formatter = ISO8601DateFormatter()
        guard let start = formatter.date(from: startDateStr),
              let end = formatter.date(from: endDateStr),
              let hrType = HKQuantityType.quantityType(forIdentifier: .heartRate) else {
            reject("INVALID_PARAMS", "Invalid start/end ISO dates or quantity type.", nil)
            return
        }

        let predicate = HKQuery.predicateForSamples(withStart: start, end: end, options: .strictStartDate)
        let sortDescriptor = NSSortDescriptor(key: HKSampleSortIdentifierStartDate, ascending: false)

        let query = HKSampleQuery(sampleType: hrType, predicate: predicate, limit: 100, sortDescriptors: [sortDescriptor]) { _, samples, error in
            if let err = error {
                reject("QUERY_ERROR", err.localizedDescription, err)
                return
            }

            var results: [[String: Any]] = []
            if let quantitySamples = samples as? [HKQuantitySample] {
                let unit = HKUnit(from: "count/min")
                for sample in quantitySamples {
                    let bpm = sample.quantity.doubleValue(for: unit)
                    results.append([
                        "metric": "heart_rate",
                        "value": bpm,
                        "unit": "bpm",
                        "measured_at": formatter.string(from: sample.startDate),
                        "source_record_id": sample.uuid.uuidString,
                        "origin_app": sample.sourceRevision.source.bundleIdentifier
                    ])
                }
            }
            resolve(results)
        }
        healthStore.execute(query)
    }
}

