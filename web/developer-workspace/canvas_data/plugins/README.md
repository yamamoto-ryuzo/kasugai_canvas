# canvas_data/plugins/

このフォルダは、プロジェクト同梱プラグインの推奨配置です。

プラグインは `<plugin-id>.js` として置き、`.kasc` に次の形式で宣言します。

```text
plugin: <plugin-id> | name=<表示名> | url=canvas_data/plugins/<plugin-id>.js | after=layers
```

詳しい作成手順は、ワークスペースルートの `AGENTS.md` と `.agents/skills/canvas-plugin-development/SKILL.md` を読んでください。
