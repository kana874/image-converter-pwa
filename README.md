# 画像変換 PWA

HEIC / HEIF / JPEG XL (JXL) を含む画像をブラウザ内で変換する GitHub Pages / PWA 版です。ベースは `heic_to_jpg_offline_v11.html` です。

## 主な機能

- HEIC / HEIF / JPEG / PNG / WebP / JXL / BMP / GIF / SVG / AVIF / TIFF等の読み込み
- JPEG / PNG / WebP / JXLへの変換
- JXLの通常圧縮（品質1～100）と画素ロスレス出力
- 複数画像の一括処理、ドラッグ＆ドロップ
- 画像ごとの左90° / 右90° / 180°回転、回転リセット
- 画像の均等分割（行×列、最大12×12）、分割位置プレビュー、個別保存 / 一括保存 / ZIP保存
- 画像の横結合 / 縦結合 / グリッド結合、並び替え、画像ごとの回転、間隔・余白・背景・サイズ調整
- 結合前の出力サイズ / 展開時メモリ目安表示と巨大Canvasの安全ガード
- 品質指定、幅800px / 1700px、任意解像度
- 目標ファイルサイズに合わせた品質・解像度調整
- ファイル名テンプレート、プリセット保存
- EXIF / GPS等メタデータ削除
- 個別保存 / 一括保存 / ZIP保存
- Service WorkerによるPWA・オフライン利用

画像データそのものは外部サーバーへ送信せず、変換はブラウザ内で実行します。HEIC / HEIF デコードには `libheif-js 1.19.8`、JXLのエンコード/デコードには `@jsquash/jxl 1.3.0`（libjxl / WebAssembly）を使用します。どちらもバージョン固定URLから取得し、Service Workerでキャッシュします。

JXL出力はブラウザ標準のCanvasエンコーダーではなくWASMで生成します。そのためChrome / Edge等でJXLを画像として直接表示できない環境でも変換と保存は可能です。アプリ内プレビューはJPEGプレビューを別途生成します。

## 分割・結合

画面上部の「変換 / 分割 / 結合」タブで機能を切り替えます。分割は複数画像へ同じ行・列設定を適用でき、端数ピクセルも欠落しないよう外周側へ配分します。結合は横 / 縦 / グリッドに対応し、ドラッグまたは↑↓ボタンで順序を変更できます。JPEG / PNG / WebP / JXLで保存でき、処理は既存のHEIC / JXLデコーダーを含めてブラウザ内で完結します。

結合では出力予定サイズとRGBA展開時の概算メモリを表示し、極端に大きいCanvasはブラウザ停止を避けるため処理を中止します。

## JXL対応範囲

- JXL → JPEG / PNG / WebP / JXL
- JPEG / PNG / WebP / HEIC等 → JXL
- JXL通常圧縮（品質指定）
- JXL画素ロスレス圧縮
- 透明度の保持
- リサイズ、回転、目標ファイルサイズ調整
- 一括保存 / ZIP保存

現時点ではアニメーションJXL、HDR / 高ビット深度を保持したままの変換、JXL内EXIF等の完全保持は対象外です。Canvas / ImageDataを中間表現に使用するため、JXLロスレスは「変換後の画素データに対する可逆圧縮」を意味し、元ファイルのメタデータや特殊な符号化特性の完全保存を意味しません。

## 単一HTML・完全オフライン版

インターネットへ一度も接続できない端末へ持ち込む用途向けに、CSS・アプリ本体・HEIC用WASM・JXL用WASMを1個のHTMLファイルへ内蔵した版を生成できます。生成したHTMLはWebサーバーやService Workerを必要とせず、Windows上でファイルを直接ダブルクリックして `file://` から実行できます。

単一HTML版では以下を外部へ取得しません。

- CSS / JavaScript
- `libheif-js` のHEIC / HEIFデコーダー
- `@jsquash/jxl` / libjxlのJXLエンコーダー・デコーダー
- アイコン、manifest、Service Worker

生成手順:

```bash
npm install --no-save --ignore-scripts esbuild@0.25.9 @jsquash/jxl@1.3.0 libheif-js@1.19.8 mediabunny@1.52.0
node scripts/build-standalone.js
node scripts/check-standalone.js
```

出力先:

```text
dist/image-converter-standalone-v1.2.0.html
```

Pull RequestではGitHub Actionsが単一HTMLを自動生成し、Chromiumで `file://` から開いた状態でJXLのエンコード→デコードと外部通信が発生しないことを確認します。生成物は `image-converter-standalone` Artifactとして取得できます。

単一HTML版はPWAとしてインストールするための版ではありません。USBメモリや社内ファイル共有等でHTMLファイルそのものを配布し、完全オフライン端末で直接開く用途を想定しています。

## GitHub Pages

`Settings` → `Pages` → `Deploy from a branch` → `main` / `/ (root)` を指定してください。

公開URL:

```text
https://kana874.github.io/image-converter-pwa/
```

## 依存ライブラリ

- libheif-js 1.19.8 (LGPL-3.0)
- @jsquash/jxl 1.3.0 (Apache-2.0、libjxlベース)
- CDN URLはバージョン固定

## バージョン

- PWA版: 1.3.0
- 単一HTML版: PWA版の同一バージョンから生成
- ベース: HEIC → JPG Offline v11

## AI共有knowledge

- AI向けの正本索引: [`.ai/INDEX.md`](.ai/INDEX.md)
- Gemini Web等の互換読取ページ: [`ai-knowledge/`](ai-knowledge/)
- 機械可読メタデータ: [`ai-knowledge/phase4.json`](ai-knowledge/phase4.json)

`.ai/` を正本とし、公開互換ページとの一致は `npm test` で検査します。

## 動画変換（プレビュー）

画像の変換・分割・結合タブに加えて、動画変換タブを追加しました。iPhoneのMOV、GalaxyのMP4（H.264 / HEVC）、WebM / MKV等を読み込み、MP4 / MOV / WebM / MKVまたはWAVへ変換します。コーデック、長辺、FPS、映像ビットレート、切り出し範囲、無音化を指定できます。複数ファイルは順番に処理します。

- Mediabunny 1.52.0（MPL-2.0、[ソース](https://github.com/Vanilagy/mediabunny/tree/v1.52.0)）とWebCodecsを利用。変換前に指定コーデック・解像度・ビットレートのエンコーダー対応状況を調べ、ハードウェア優先 → 自動 → ソフトウェア優先の順で利用可能な方式を選びます。実行時のエンコーダー構成エラーも新規出力で再試行します。ハードウェア利用自体は保証しません。
- PWAは初回オンライン時に動画エンジンを取得・キャッシュします。単一HTML生成時はnpmでインストールした同バージョンのエンジンを内蔵します。ファイルは外部へ送信しません。
- 入力サイズの固定上限は撤廃しました。BlobSourceで必要な範囲を読み、StreamTargetで順次出力します。自動設定では入力または推定出力が128 MiBを超える場合、またはメモリ残量を超える場合にOPFS（ブラウザ内の一時ファイル）を優先します。OPFSが利用できない場合は小容量のメモリ出力に限定します。メモリ出力は保存待ち合計256 MiBまで、出力は4K相当まで。OPFSの利用可否・空き容量、実際のメモリ消費は端末とコーデックに依存します。変換結果の削除・クリア・再変換時に一時ファイルを削除します。ブラウザ異常終了時は一時ファイルが残る可能性があり、必要に応じサイトデータを消去してください。HDR、Log、Dolby Vision、HDR10+、スローモーション編集情報、特殊音声等の完全保持は未対応。未対応コーデックはエラーを表示し、音声を黙って捨てません。FFmpeg.wasmによるフォールバックは未実装。
- この段階ではWebCodecsによる再エンコード、切り出し、音声抽出を対象とし、動画結合・GIF・無劣化リマックス・厳密な容量上限は対象外です。

### HDR動画のSDR変換

PQ / HLGの転送特性が検出された映像は、Mediabunnyのフレーム処理とブラウザの8-bit sRGB Canvasを利用してSDRに変換します。ハイライト処理はブラウザ依存で、HDR10+ / Dolby Visionの動的メタデータや厳密な色・輝度の再現は保証しません。出力のHDR転送特性が残った場合は保存せずエラーにします。元動画を変更することはありません。合成VP9 10-bit PQ素材のCIテストを追加しました。Galaxyの実機HEVC素材は未検証です。
