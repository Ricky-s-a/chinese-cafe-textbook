# chinese-cafe-textbook

中国カフェで使うための例文格納用のリポジトリです。

設計メモ: [docs/design.md](docs/design.md)

## Webページ

GitHub Pagesを有効化すると、次のURLで読めます。

https://ricky-s-a.github.io/chinese-cafe-textbook/

有効化手順: GitHubのリポジトリで **Settings -> Pages -> Build and deployment -> Source: Deploy from a branch -> Branch: main -> /(root)** を選んで保存します。

Webページでは次を切り替えられます。

- カテゴリーでレッスンを絞り込み（検索と併用可能）
- 簡体字 / 繁体字
- 初級: 中国語・ピンイン・日本語訳・単語を表示
- 中級: 日本語訳を隠し、発話をタップすると表示
- 上級: 中国語だけを表示し、発話をタップするとピンインと日本語訳を表示
- 単語をタップすると、新HSK 3.0（2025年大纲）の級（1〜6級・7-9級、語彙表にない単語は「HSK語彙表外」）と例文を表示
- 単語欄はHSK3級未満の学習者を想定し、各レッスン15〜16件。会話理解を妨げるHSK3級以上の語と、語彙表外でも必要なフレーズ・複合語を優先して載せています
- 単語欄の下に、テーマに沿ったフリートーク質問を3問表示（難易度切り替えに連動）
- 会話文は発話ごと・通し再生、単語は単語ごとに音声再生（事前生成した音声ファイルで、A・単語は女性、Bは男性の大陸普通话。ファイルが読めない場合は端末の読み上げ機能にフォールバック）

## データ生成

レッスンMarkdown、`app.js`、`styles.css` のいずれかを編集したら、次を実行して `data/lessons.json` を再生成し、CSS・JS・JSONのキャッシュ用バージョンを内容ハッシュから自動更新します。`?v=` は手で編集しません。

```bash
python3 scripts/build_lessons_json.py
```

生成物が最新かどうかだけを確認する場合は `--check` を付けます（何も書き込みません）。GitHub Actionsでもpush・Pull Requestのたびに同じ確認を実行し、古い生成物のままなら失敗します。

```bash
python3 scripts/build_lessons_json.py --check
```

スクリプトは、レッスン番号が001から欠番なく続いていること、各14発話、単語は各1〜20件、フリートーク質問は各3問、READMEのレッスンリンクがレッスンファイルと一致すること、各レッスンに既知のカテゴリーが1つ割り当てられ、全単語が自レッスンの会話文に出現すること、全単語にHSK級の登録があることを検証し、カテゴリー別・HSK級別件数とアセット版数を表示します。

レッスンを追加するときは、次の4つを行ってから上のスクリプトを実行します。

1. `lessons/` に次の番号のMarkdownファイルを追加する（例: `101-标题.md`）
2. `scripts/build_lessons_json.py` の `LESSON_CATEGORIES` にその番号のカテゴリーを追加する
3. 新しい単語のHSK級を `data/hsk_levels.json` の `levels` に追加する（1〜6、`"7-9"`、語彙表にない場合は `null`）
4. 下のレッスン一覧にリンクを追加する

## HSK級データの出典

単語のHSK級は、新HSK 3.0の《中文水平考试 HSK 考试大纲》（中外语言交流合作中心、2025年11月発表、2026年7月施行）の語彙表に基づきます。照合には [ofou/hsk](https://github.com/ofou/hsk) の `词汇.csv`（MIT License、Copyright (c) 2021 Shawky）を使い、このリポジトリの単語分だけを `data/hsk_levels.json` に取り込んでいます。同じ単語が複数回載っている場合はピンインが一致する項目を、なければ最初に登場する級を採用しました。

## レッスン一覧

- [001 减肥](lessons/001-%E5%87%8F%E8%82%A5.md)
- [002 咖啡店点单](lessons/002-%E5%92%96%E5%95%A1%E5%BA%97%E7%82%B9%E5%8D%95.md)
- [003 自我介绍](lessons/003-%E8%87%AA%E6%88%91%E4%BB%8B%E7%BB%8D.md)
- [004 天气](lessons/004-%E5%A4%A9%E6%B0%94.md)
- [005 周末计划](lessons/005-%E5%91%A8%E6%9C%AB%E8%AE%A1%E5%88%92.md)
- [006 购物买衣服](lessons/006-%E8%B4%AD%E7%89%A9%E4%B9%B0%E8%A1%A3%E6%9C%8D.md)
- [007 问路](lessons/007-%E9%97%AE%E8%B7%AF.md)
- [008 乘坐地铁](lessons/008-%E4%B9%98%E5%9D%90%E5%9C%B0%E9%93%81.md)
- [009 看电影](lessons/009-%E7%9C%8B%E7%94%B5%E5%BD%B1.md)
- [010 做饭](lessons/010-%E5%81%9A%E9%A5%AD.md)
- [011 运动健身](lessons/011-%E8%BF%90%E5%8A%A8%E5%81%A5%E8%BA%AB.md)
- [012 学习中文](lessons/012-%E5%AD%A6%E4%B9%A0%E4%B8%AD%E6%96%87.md)
- [013 工作会议](lessons/013-%E5%B7%A5%E4%BD%9C%E4%BC%9A%E8%AE%AE.md)
- [014 旅行订酒店](lessons/014-%E6%97%85%E8%A1%8C%E8%AE%A2%E9%85%92%E5%BA%97.md)
- [015 机场出行](lessons/015-%E6%9C%BA%E5%9C%BA%E5%87%BA%E8%A1%8C.md)
- [016 看医生](lessons/016-%E7%9C%8B%E5%8C%BB%E7%94%9F.md)
- [017 手机应用](lessons/017-%E6%89%8B%E6%9C%BA%E5%BA%94%E7%94%A8.md)
- [018 家庭聚会](lessons/018-%E5%AE%B6%E5%BA%AD%E8%81%9A%E4%BC%9A.md)
- [019 生日派对](lessons/019-%E7%94%9F%E6%97%A5%E6%B4%BE%E5%AF%B9.md)
- [020 宠物](lessons/020-%E5%AE%A0%E7%89%A9.md)
- [021 读书](lessons/021-%E8%AF%BB%E4%B9%A6.md)
- [022 音乐](lessons/022-%E9%9F%B3%E4%B9%90.md)
- [023 拍照](lessons/023-%E6%8B%8D%E7%85%A7.md)
- [024 公园散步](lessons/024-%E5%85%AC%E5%9B%AD%E6%95%A3%E6%AD%A5.md)
- [025 超市购物](lessons/025-%E8%B6%85%E5%B8%82%E8%B4%AD%E7%89%A9.md)
- [026 餐厅点菜](lessons/026-%E9%A4%90%E5%8E%85%E7%82%B9%E8%8F%9C.md)
- [027 喝茶](lessons/027-%E5%96%9D%E8%8C%B6.md)
- [028 咖啡种类](lessons/028-%E5%92%96%E5%95%A1%E7%A7%8D%E7%B1%BB.md)
- [029 甜点](lessons/029-%E7%94%9C%E7%82%B9.md)
- [030 早餐](lessons/030-%E6%97%A9%E9%A4%90.md)
- [031 午餐便当](lessons/031-%E5%8D%88%E9%A4%90%E4%BE%BF%E5%BD%93.md)
- [032 晚餐聚会](lessons/032-%E6%99%9A%E9%A4%90%E8%81%9A%E4%BC%9A.md)
- [033 水果](lessons/033-%E6%B0%B4%E6%9E%9C.md)
- [034 蔬菜市场](lessons/034-%E8%94%AC%E8%8F%9C%E5%B8%82%E5%9C%BA.md)
- [035 外卖](lessons/035-%E5%A4%96%E5%8D%96.md)
- [036 快递](lessons/036-%E5%BF%AB%E9%80%92.md)
- [037 租房](lessons/037-%E7%A7%9F%E6%88%BF.md)
- [038 搬家](lessons/038-%E6%90%AC%E5%AE%B6.md)
- [039 邻居](lessons/039-%E9%82%BB%E5%B1%85.md)
- [040 打扫房间](lessons/040-%E6%89%93%E6%89%AB%E6%88%BF%E9%97%B4.md)
- [041 洗衣服](lessons/041-%E6%B4%97%E8%A1%A3%E6%9C%8D.md)
- [042 修理东西](lessons/042-%E4%BF%AE%E7%90%86%E4%B8%9C%E8%A5%BF.md)
- [043 银行开户](lessons/043-%E9%93%B6%E8%A1%8C%E5%BC%80%E6%88%B7.md)
- [044 换钱](lessons/044-%E6%8D%A2%E9%92%B1.md)
- [045 邮局寄信](lessons/045-%E9%82%AE%E5%B1%80%E5%AF%84%E4%BF%A1.md)
- [046 理发](lessons/046-%E7%90%86%E5%8F%91.md)
- [047 美容护肤](lessons/047-%E7%BE%8E%E5%AE%B9%E6%8A%A4%E8%82%A4.md)
- [048 买鞋](lessons/048-%E4%B9%B0%E9%9E%8B.md)
- [049 眼镜](lessons/049-%E7%9C%BC%E9%95%9C.md)
- [050 手表礼物](lessons/050-%E6%89%8B%E8%A1%A8%E7%A4%BC%E7%89%A9.md)
- [051 学校生活](lessons/051-%E5%AD%A6%E6%A0%A1%E7%94%9F%E6%B4%BB.md)
- [052 考试准备](lessons/052-%E8%80%83%E8%AF%95%E5%87%86%E5%A4%87.md)
- [053 图书馆](lessons/053-%E5%9B%BE%E4%B9%A6%E9%A6%86.md)
- [054 在线课程](lessons/054-%E5%9C%A8%E7%BA%BF%E8%AF%BE%E7%A8%8B.md)
- [055 语言交换](lessons/055-%E8%AF%AD%E8%A8%80%E4%BA%A4%E6%8D%A2.md)
- [056 办公室日常](lessons/056-%E5%8A%9E%E5%85%AC%E5%AE%A4%E6%97%A5%E5%B8%B8.md)
- [057 加班](lessons/057-%E5%8A%A0%E7%8F%AD.md)
- [058 请假](lessons/058-%E8%AF%B7%E5%81%87.md)
- [059 出差](lessons/059-%E5%87%BA%E5%B7%AE.md)
- [060 面试](lessons/060-%E9%9D%A2%E8%AF%95.md)
- [061 新同事](lessons/061-%E6%96%B0%E5%90%8C%E4%BA%8B.md)
- [062 项目讨论](lessons/062-%E9%A1%B9%E7%9B%AE%E8%AE%A8%E8%AE%BA.md)
- [063 电脑问题](lessons/063-%E7%94%B5%E8%84%91%E9%97%AE%E9%A2%98.md)
- [064 网络购物](lessons/064-%E7%BD%91%E7%BB%9C%E8%B4%AD%E7%89%A9.md)
- [065 社交媒体](lessons/065-%E7%A4%BE%E4%BA%A4%E5%AA%92%E4%BD%93.md)
- [066 视频通话](lessons/066-%E8%A7%86%E9%A2%91%E9%80%9A%E8%AF%9D.md)
- [067 游戏](lessons/067-%E6%B8%B8%E6%88%8F.md)
- [068 登山](lessons/068-%E7%99%BB%E5%B1%B1.md)
- [069 跑步比赛](lessons/069-%E8%B7%91%E6%AD%A5%E6%AF%94%E8%B5%9B.md)
- [070 游泳](lessons/070-%E6%B8%B8%E6%B3%B3.md)
- [071 瑜伽](lessons/071-%E7%91%9C%E4%BC%BD.md)
- [072 骑自行车](lessons/072-%E9%AA%91%E8%87%AA%E8%A1%8C%E8%BD%A6.md)
- [073 露营](lessons/073-%E9%9C%B2%E8%90%A5.md)
- [074 钓鱼](lessons/074-%E9%92%93%E9%B1%BC.md)
- [075 园艺](lessons/075-%E5%9B%AD%E8%89%BA.md)
- [076 绘画](lessons/076-%E7%BB%98%E7%94%BB.md)
- [077 书法](lessons/077-%E4%B9%A6%E6%B3%95.md)
- [078 跳舞](lessons/078-%E8%B7%B3%E8%88%9E.md)
- [079 唱歌](lessons/079-%E5%94%B1%E6%AD%8C.md)
- [080 看展览](lessons/080-%E7%9C%8B%E5%B1%95%E8%A7%88.md)
- [081 博物馆](lessons/081-%E5%8D%9A%E7%89%A9%E9%A6%86.md)
- [082 古镇旅行](lessons/082-%E5%8F%A4%E9%95%87%E6%97%85%E8%A1%8C.md)
- [083 海边度假](lessons/083-%E6%B5%B7%E8%BE%B9%E5%BA%A6%E5%81%87.md)
- [084 温泉](lessons/084-%E6%B8%A9%E6%B3%89.md)
- [085 滑雪](lessons/085-%E6%BB%91%E9%9B%AA.md)
- [086 赏花](lessons/086-%E8%B5%8F%E8%8A%B1.md)
- [087 节日庆祝](lessons/087-%E8%8A%82%E6%97%A5%E5%BA%86%E7%A5%9D.md)
- [088 春节](lessons/088-%E6%98%A5%E8%8A%82.md)
- [089 中秋节](lessons/089-%E4%B8%AD%E7%A7%8B%E8%8A%82.md)
- [090 圣诞节](lessons/090-%E5%9C%A3%E8%AF%9E%E8%8A%82.md)
- [091 新年计划](lessons/091-%E6%96%B0%E5%B9%B4%E8%AE%A1%E5%88%92.md)
- [092 梦想](lessons/092-%E6%A2%A6%E6%83%B3.md)
- [093 节约钱](lessons/093-%E8%8A%82%E7%BA%A6%E9%92%B1.md)
- [094 环保生活](lessons/094-%E7%8E%AF%E4%BF%9D%E7%94%9F%E6%B4%BB.md)
- [095 志愿者活动](lessons/095-%E5%BF%97%E6%84%BF%E8%80%85%E6%B4%BB%E5%8A%A8.md)
- [096 照顾老人](lessons/096-%E7%85%A7%E9%A1%BE%E8%80%81%E4%BA%BA.md)
- [097 孩子教育](lessons/097-%E5%AD%A9%E5%AD%90%E6%95%99%E8%82%B2.md)
- [098 朋友聚会](lessons/098-%E6%9C%8B%E5%8F%8B%E8%81%9A%E4%BC%9A.md)
- [099 告别](lessons/099-%E5%91%8A%E5%88%AB.md)
- [100 未来计划](lessons/100-%E6%9C%AA%E6%9D%A5%E8%AE%A1%E5%88%92.md)
