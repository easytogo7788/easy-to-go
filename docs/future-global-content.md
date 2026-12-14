# Easy to Go｜未来全球地点扩展

## 现在不做
第一版只上线东京。不开放用户直接发布内容。

## 未来资料结构
每个地点预留：
- country_code：国家代码，例如 JP
- country_name：国家名
- city：城市
- area：区域
- tags：地点标签（各城市可有自己的标签映射）
- stay_minutes：建议停留
- meal_area_note：附近适合用餐的区域特点
- source_urls：攻略来源
- checked_at：最后核对日期
- status：draft / reviewed / published

## 用餐规则
不把单一餐厅作为主要目的地。根据上午或下午最后一个地点，显示附近用餐区域的特点与 Google Maps 搜索入口；午餐预留 60 分钟，晚餐预留 90 分钟，可调整。

## 社群共建路线
1. 开源初期：网友通过 GitHub Issue / Pull Request 提交地点，必须提供来源、图片授权说明与建议标签。
2. 内容先进入 draft，由维护者审核后才发布到网站。
3. 以后若非技术用户很多，再做网站投稿表单；表单也只进入待审核区，不直接上线。

## 原则
不开后端、不用付费 API、不让未审核内容直接出现在正式推荐中。