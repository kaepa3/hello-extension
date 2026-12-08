/**
 * 勤怠定型文マスターデータ
 *
 * 各コマンドID（manifest.json の commands と対応）に対する挿入テキストをここで一元管理します。
 * 文言をカスタマイズする場合は、以下の値を編集して chrome://extensions/ から拡張機能を再読み込みしてください。
 */
export const TEMPLATES = Object.freeze({
  'insert-1': 'おはようございます。業務を開始します。',
  'insert-2': 'お疲れ様でした。本日の業務を終了します。',
  'insert-3': '休憩に入ります。',
  'insert-4': '休憩から戻りました。',
});
