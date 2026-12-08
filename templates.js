/**
 * 勤怠定型文マスターデータ
 *
 * 各コマンドID（manifest.json の commands と対応）に対する挿入テキストをここで一元管理します。
 * 文言をカスタマイズする場合は、以下の値を編集して chrome://extensions/ から拡張機能を再読み込みしてください。
 */
export const TEMPLATES = Object.freeze({
  'insert-1': 'おはようございます。出社いたしました。',
  'insert-2': 'お疲れ様です。退社します。',
  'insert-3': 'おはようございます。テレワーク開始いたします。',
  'insert-4': 'お疲れ様です。テレワークを終了いたします。',
});
