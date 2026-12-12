import Foundation
import ImageIO
import CoreImage
import CoreGraphics
import UniformTypeIdentifiers

// Použití: render_crop decisions.json indir outdir maxSide [kvalita 0-1, výchozí 0.9]
// decisions: [{author,file,out,crop:[x,y,w,h]|null,ev}]  – stejné zpracování jako poc.swift "render"
// (loadFull + crop + fit), jen s volitelnou maximální delší stranou. Originály jen čte.
let srgb = CGColorSpace(name: CGColorSpace.sRGB)!
let ciContext = CIContext(options: [.cacheIntermediates: false])
func mkctx(_ w: Int, _ h: Int) -> CGContext {
  CGContext(data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: 0, space: srgb,
            bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
}
func resize(_ cg: CGImage, w: Int, h: Int) -> CGImage {
  let c = mkctx(w, h); c.interpolationQuality = .high
  c.draw(cg, in: CGRect(x: 0, y: 0, width: w, height: h)); return c.makeImage()!
}
func fit(_ cg: CGImage, maxSide: Int) -> CGImage {
  let m = max(cg.width, cg.height); if m <= maxSide { return cg }
  let s = Double(maxSide) / Double(m)
  return resize(cg, w: max(1, Int((Double(cg.width) * s).rounded())), h: max(1, Int((Double(cg.height) * s).rounded())))
}
func isRAW(_ p: String) -> Bool { p.lowercased().hasSuffix(".arw") }
func loadFull(_ path: String, ev evIn: Double?) -> CGImage? {
  let url = URL(fileURLWithPath: path)
  if isRAW(path) {
    guard let f = CIRAWFilter(imageURL: url) else { return nil }
    f.scaleFactor = 1.0
    f.exposure = Float(evIn ?? 0); f.boostShadowAmount = 1.0; f.shadowBias = 0.6; f.localToneMapAmount = 0.6
    guard let o = f.outputImage else { return nil }
    return ciContext.createCGImage(o, from: o.extent, format: .RGBA8, colorSpace: srgb)
  }
  guard let src = CGImageSourceCreateWithURL(url as CFURL, nil) else { return nil }
  let props = CGImageSourceCopyPropertiesAtIndex(src, 0, nil) as? [CFString: Any] ?? [:]
  let m = max(props[kCGImagePropertyPixelWidth] as? Int ?? 6000, props[kCGImagePropertyPixelHeight] as? Int ?? 6000)
  let opts: [CFString: Any] = [kCGImageSourceCreateThumbnailFromImageAlways: true, kCGImageSourceCreateThumbnailWithTransform: true,
                               kCGImageSourceThumbnailMaxPixelSize: m, kCGImageSourceShouldCacheImmediately: true]
  guard let cg = CGImageSourceCreateThumbnailAtIndex(src, 0, opts as CFDictionary) else { return nil }
  let c = mkctx(cg.width, cg.height); c.draw(cg, in: CGRect(x: 0, y: 0, width: cg.width, height: cg.height))
  return c.makeImage()
}
func writeJPEG(_ cg: CGImage, to path: String, q: Double) {
  let url = URL(fileURLWithPath: path)
  guard let dest = CGImageDestinationCreateWithURL(url as CFURL, UTType.jpeg.identifier as CFString, 1, nil) else { return }
  CGImageDestinationAddImage(dest, cg, [kCGImageDestinationLossyCompressionQuality: q] as CFDictionary)
  CGImageDestinationFinalize(dest)
}
let args = CommandLine.arguments
guard args.count >= 5 else { print("usage: render_crop decisions.json indir outdir maxSide"); exit(2) }
let dec = try! JSONSerialization.jsonObject(with: Data(contentsOf: URL(fileURLWithPath: args[1]))) as! [[String: Any]]
let indir = args[2], outdir = args[3], maxSide = Int(args[4]) ?? 800
let jpegQ = args.count >= 6 ? (Double(args[5]) ?? 0.9) : 0.9
try? FileManager.default.createDirectory(atPath: outdir, withIntermediateDirectories: true)
let q = OperationQueue(); q.maxConcurrentOperationCount = 6
for d in dec {
  q.addOperation { autoreleasepool {
    let a = d["author"] as! String, f = d["file"] as! String
    let name = (d["out"] as? String) ?? (a + "_" + (f as NSString).deletingPathExtension + ".jpg")
    guard let full = loadFull(indir + "/" + a + "/" + f, ev: d["ev"] as? Double) else { FileHandle.standardError.write("nelze načíst \(a)/\(f)\n".data(using: .utf8)!); return }
    var img = full
    if let c = d["crop"] as? [Double] {
      let W = Double(full.width), H = Double(full.height)
      let r = CGRect(x: c[0] * W, y: c[1] * H, width: c[2] * W, height: c[3] * H).integral
      if let cc = full.cropping(to: r) { img = cc }
    }
    writeJPEG(fit(img, maxSide: maxSide), to: outdir + "/" + name, q: jpegQ)
  } }
}
q.waitUntilAllOperationsAreFinished()
