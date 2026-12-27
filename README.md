# 接力复盘

[打开工作台](https://tttw-cpu.github.io/ashare-review-pages/workbench/) · 本地可直接打开 `workbench/index.html`。根目录和旧版书签均转入同一页面。

- 接力池按所选收盘日列出首板与二板。内置快照在 `workbench/limit-desk/snapshot.js`，手动查询其他日期需要东方财富、腾讯行情可用。
- 竞价练习先核对开盘条件，勾选显示盘后结果后再提交。全天一字排除，不根据日线推断委托成交。
- 高手案例保留公开截图来源，无法证明长期胜率。情绪周期与龙头回测沿用 `workbench/research-data.js` 和原始工作簿的历史口径。

推送到 main 发布 GitHub Pages。原有行情脚本与 data/market.json 独立保留，不作为接力池数据源。
