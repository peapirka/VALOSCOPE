'use strict';

// 战术术语知识库 —— VALOSCOPE 无畏档案「战术教练」底层词典
//
// 口径纪律：
// 1. 主文案一律中文；英文只放在 alias 里做检索，不进界面正文。
// 2. plain 是一句话人话解释；key 是本条最容易讲错、最值得记住的要点。
//    资料来自公开的 VALORANT 共识与中文社区教学，不是游戏提供的真值。
// 3. stage 对应教练点评的六段决策链，便于按阶段取词。
// 4. 纯函数、双环境可用；顶层名字带 COACH_ 前缀，避免与 app.js 冲突。

const COACH_GLOSSARY_GROUPS = [
  { id: 'angle', name: '预瞄与架位' },
  { id: 'peek', name: '探点与身法' },
  { id: 'gun', name: '枪法与击杀' },
  { id: 'team', name: '交火与协作' },
  { id: 'map', name: '控图与执行' },
  { id: 'economy', name: '经济' },
  { id: 'clutch', name: '残局与爆能器' },
  { id: 'common', name: '通用' },
];

const COACH_GLOSSARY = [
  // ---- 预瞄与架位 ----
  { term: '预瞄', alias: ['pre-aim', 'preaim', '提前瞄准'], group: 'angle', stage: '控图架位',
    plain: '敌人还没出现，准星就先放到爆头线和常规接触点上。',
    key: '分行进式、提前式、渐进式三种；关键是别让准星跟着脚走，预瞄省掉的是「看到人再找人」那零点几秒。' },
  { term: '爆头线', alias: ['headline', '头线'], group: 'angle', stage: '交火枪法',
    plain: '推进时准星保持在敌人头部大概的高度。',
    key: '站立头部离地约 1.6 米；头线是相对高度，上下坡、过箱子和蹲下时都要重新判断，不是死记一条水平线。' },
  { term: '架枪', alias: ['hold', '架点'], group: 'angle', stage: '控图架位',
    plain: '静止盯死一条枪线，等敌人出现。',
    key: '架枪赚的是对方必须拉出来找你的时间；一直架同一角度会被针对性预瞄，20~30 秒没信息就该换位。' },
  { term: '直架', alias: ['直角架', '正架'], group: 'angle', stage: '控图架位',
    plain: '正面硬架，站在对方常规预瞄的位置上。',
    key: '信息多但容错低：你和对方准星对着同一条线，先被预瞄到就很难靠反应赢。直角属于劣势角。' },
  { term: '斜架', alias: ['斜角架'], group: 'angle', stage: '控图架位',
    plain: '站斜角架枪，和敌人拉出的方向不成直角。',
    key: '斜角会压低对方的横向有效移速，属于优势角；交火后也更容易缩回掩体。' },
  { term: '非预瞄位', alias: ['非常规位', 'off-angle'], group: 'angle', stage: '控图架位',
    plain: '站非常规位置，让对方第一时间瞄不到。',
    key: '成本低、收益高，但不能用成习惯；同一位置被摸清一次就失效，要配合换位。' },
  { term: '架过点', alias: ['架过路', 'crossing'], group: 'angle', stage: '控图架位',
    plain: '提前架住敌人横向经过的路线。',
    key: '生存率高、信息少：守的是「他一定会经过」的线，其他路线得靠队友覆盖，否则等于把信息让出去。' },
  { term: '小缝架', alias: ['缝隙架'], group: 'angle', stage: '控图架位',
    plain: '只露极小一条缝隙获取信息，不贪身位。',
    key: '只回答「有没有人」，拿不到精确站位；露出的瞬间要站定，边晃边看等于没看。' },
  { term: '近大远小', alias: ['近大远小', '视角差', '角度优势'], group: 'angle', stage: '控图架位',
    plain: '离掩体远的一方视野更广，会先看到贴着掩体的一方。',
    key: '贴墙架看着隐蔽，其实在对方眼里是大目标；往后撤半步，让对方先暴露，才是优势角。' },

  // ---- 探点与身法 ----
  { term: '小拉', alias: ['jiggle peek', '小幅探点'], group: 'peek', stage: '首次接触',
    plain: '极小幅度探头，拿信息或骗对方开枪。',
    key: '露出不到半个身位，代价极低；只能知道有人没人，想知道精确位置得靠更大的身位或队友报点。' },
  { term: '晃身', alias: ['jiggle', '反复探点'], group: 'peek', stage: '首次接触',
    plain: '反复快速探头，骗技能、骗开枪。',
    key: '对方沉得住气就白露；但骗到一枪就能知道他在哪、拿什么枪、架哪个角。' },
  { term: '大拉', alias: ['wide swing', '大幅拉出'], group: 'peek', stage: '首次接触',
    plain: '一次性大幅拉出掩体，打乱对方预瞄。',
    key: '利用「你的画面先出现他、他的画面里你还在移动」的视角差；但对方若正预瞄你大拉的位置，就是撞子弹。' },
  { term: '摆射', alias: ['swing shoot'], group: 'peek', stage: '交火枪法',
    plain: '横向摆动拉出并对枪。',
    key: '摆出去的瞬间要能急停，否则散布惩罚很重；摆幅和停枪是两件事，别只练摆。' },
  { term: '骗枪大拉', alias: ['pop swing', 'poping swing', 'popping swing', 'peek peek 大拉'], group: 'peek', stage: '首次接触',
    plain: '先晃身骗枪，最后突然大拉，趁对方枪还没稳下来打他。',
    key: '核心是「骗完再拉」，不是单纯多晃几下；对方如果打的是提前枪，你反而白给，别为了晃而晃。' },
  { term: '蹲拉', alias: ['crouch peek', '蹲探'], group: 'peek', stage: '首次接触',
    plain: '蹲着探头，压低身位躲开对方的头线。',
    key: '蹲下移动更慢更安静；用来规避预瞄头线很好，但别蹲着长距离转移。' },
  { term: '跳拉', alias: ['jump peek', '跳探'], group: 'peek', stage: '首次接触',
    plain: '跳出去骗枪或制造节奏，落地再打。',
    key: '对付狙位特别有用，对方很难空摘；但空中开火精度差，信息拿到后落地要急停再打。' },
  { term: '急停', alias: ['counter strafe', '刹车'], group: 'peek', stage: '交火枪法',
    plain: '用反向移动键刹住身体，保证第一发精准。',
    key: '移动中开枪的散布惩罚很重；「露头 → 站定 → 看 → 打」里，站定这一步省不掉。' },
  { term: '背闪', alias: ['turn away', '背身躲闪'], group: 'peek', stage: '交火之后',
    plain: '听到闪光爆点后立刻转身，避免被白。',
    key: '靠的是声音提示和预判，不是看到才转；转完还得记住刚才对方的位置。' },
  { term: '干拉', alias: ['dry peek', '裸拉'], group: 'peek', stage: '首次接触',
    plain: '没有烟、闪或队友配合，裸身出去对枪。',
    key: '无信息、无道具、无队友时就是白给；职业比赛几乎不用，唯一的用途是对方绝对想不到。' },
  { term: '提前枪', alias: ['pre-fire', '预开枪'], group: 'peek', stage: '首次接触',
    plain: '朝预瞄点提前开火，不等看见人。',
    key: '省掉反应时间，但非消音武器会暴露位置；打完一定要换角度，别站在原地等第二个人。' },

  // ---- 枪法与击杀 ----
  { term: '甩枪', alias: ['flick', 'flick shot'], group: 'gun', stage: '交火枪法',
    plain: '准星瞬间甩到目标身上。',
    key: '高分段拼的不是甩得多快，是到位那一下停得住；过冲再修回来要多花几十毫秒。' },
  { term: '跟枪', alias: ['tracking'], group: 'gun', stage: '交火枪法',
    plain: '持续移动准星跟随目标。',
    key: '适合移动目标，和甩枪互补；跟枪要先看清移动方向，别用甩枪的思路去追。' },
  { term: '泼水', alias: ['spray', '扫射'], group: 'gun', stage: '交火枪法',
    plain: '压枪连续扫射，用弹幕压住对方。',
    key: '近距离压制用，中远距离别泼；扫完记得换弹或换点，别在对方听得到的位置补弹。' },
  { term: '一发爆头', alias: ['one tap', 'one-tap'], group: 'gun', stage: '交火枪法',
    plain: '一发子弹命中头部直接带走目标。',
    key: '狂徒全距离一发头部击杀满甲目标，幻影 20 米内也能；前提是准星真在头线上。' },
  { term: '墙穿', alias: ['wallbang', '穿射'], group: 'gun', stage: '交火枪法',
    plain: '隔着薄墙把敌人打死。',
    key: '薄材质才吃得穿，穿透会掉伤害；穿完可能暴露你的位置，别指望连穿同样的点。' },
  { term: '空中击杀', alias: ['air kill'], group: 'gun', stage: '交火枪法',
    plain: '跳在空中的时候完成击杀。',
    key: '高风险高收益，多半靠对方没预瞄到高度；不能当成常规枪法训练目标。' },
  { term: '打残', alias: ['damage', '伤害'], group: 'gun', stage: '交火之后',
    plain: '对敌人造成明显伤害，但没拿到击杀。',
    key: '打残要立刻报点，让队友补枪；不报点的伤害等于没打，还给了对方喘息机会。' },
  { term: '狙位', alias: ['operator angle', '大狙位'], group: 'gun', stage: '控图架位',
    plain: '对面有狙击枪在架的位置。',
    key: '别用常规身位去探；用烟隔断、跳拉或先骗一枪，再决定是绕还是打。' },

  // ---- 交火与协作 ----
  { term: '补枪', alias: ['trade', '换枪'], group: 'team', stage: '交火之后',
    plain: '队友倒下后，立刻换掉击杀队友的敌人。',
    key: '倒地前报点、两人占两条枪线才有机会补；追着第二个人打，往往把自己也送掉。' },
  { term: '拉枪线', alias: ['trade kill', '吸引火力'], group: 'team', stage: '交火之后',
    plain: '主动暴露吸引火力，为队友创造侧身机会。',
    key: '牺牲是有目的的，拉之前要确认队友真的能打到；没人跟枪的拉线就是白给。' },
  { term: '双拉', alias: ['double peek'], group: 'team', stage: '交火之后',
    plain: '两人先后或同时探头，互相掩护。',
    key: '先后拉要错开时间、同时拉要错开角度；排队进同一条枪线，等于一个人打两个靶。' },
  { term: '交叉火力', alias: ['crossfire'], group: 'team', stage: '交火之后',
    plain: '两条不同角度的枪线互相保护。',
    key: '同一条枪线只站一个人；两个掩体、两个角度打同一个入口，对方拉出来就要同时吃两边。' },
  { term: '反清', alias: ['re-clear', '反打'], group: 'team', stage: '交火之后',
    plain: '退回掩体后借队友道具，再主动清回原来失去的位置。',
    key: '和回防的区别是目标不一定是包点——中路被占、长廊被占都要反清；先要道具再出去，别裸身回去。' },
  { term: '断后', alias: ['backstab watch', '看后'], group: 'team', stage: '控图架位',
    plain: '盯住后方，防止被绕。',
    key: '有人绕后就一定要有人看后；绕来绕去时，最后留下的那个人往往拿最多信息。' },
  { term: '局部多打少', alias: ['local advantage', '人数优势'], group: 'team', stage: '交火之后',
    plain: '在关键交火区域形成人数优势。',
    key: '全图人数持平没意义，要看即将开枪的那一小块地方有几个人。' },

  // ---- 控图与执行 ----
  { term: '默认', alias: ['default'], group: 'map', stage: '控图架位',
    plain: '开局慢控图、静音接触，不急着进点。',
    key: '默认是为了拿信息，不是为了耗时间；60 秒内必须定方向，否则最后 20 秒仓促进点连包都下不了。' },
  { term: '静音接触', alias: ['silent contact', '静步'], group: 'map', stage: '控图架位',
    plain: '不开枪、不乱交技能，静步侦查。',
    key: '静步牺牲速度换信息；队友在另一边制造动静时，静音接触的价值最大。' },
  { term: '单摸', alias: ['lurk', '摸点'], group: 'map', stage: '控图架位',
    plain: '单独慢推，寻找突破口。',
    key: '抓的是对方回防或转点的时机；单摸要给自己留退路，被抓单就白送。' },
  { term: '绕后', alias: ['flank', '绕背'], group: 'map', stage: '控图架位',
    plain: '摸到敌人背后形成夹击。',
    key: '绕得久就要防「反绕」；绕后的人越多，正面越空，要算清楚人数账。' },
  { term: '夹击', alias: ['split push'], group: 'map', stage: '控图架位',
    plain: '两路同时进攻一个点。',
    key: '两路要同步；一路先死另一路就成了单独干拉。' },
  { term: '前压', alias: ['push', '顶前'], group: 'map', stage: '控图架位',
    plain: '防守方主动顶出去拿信息或抓人。',
    key: '拿信息是赚的，但顶出去死了就把防线送了；前压前先想好退路和谁帮你补枪。' },
  { term: '赌点', alias: ['stack', '重守'], group: 'map', stage: '控图架位',
    plain: '多人集中守一个包点。',
    key: '赌赢一波很爽，赌输就是整局被转点牵着走；其他点至少要有信息手段。' },
  { term: '清点', alias: ['clear', '搜点'], group: 'map', stage: '交火之后',
    plain: '逐个搜索并清除角落敌人。',
    key: '和「搜点」不同：搜点只确认有没有人，清点要用技能或枪把人赶走、打掉。' },
  { term: '提点', alias: ['take site', '下点'], group: 'map', stage: '首次接触',
    plain: '通过道具和配合把一个点位清下来。',
    key: '提点靠的是同步，不是两个人先后裸拉；道具没到位就别急着进。' },
  { term: '爆弹', alias: ['execute', '道具同步'], group: 'map', stage: '首次接触',
    plain: '全队集中交烟、闪、火，快速进点。',
    key: '烟切断视野、闪逼退人、火逼离位；三样要在同一两三秒内同步，散着交等于白交。' },
  { term: '快攻', alias: ['rush', 'Rush'], group: 'map', stage: '首次接触',
    plain: '集中资源快速冲包点。',
    key: '靠速度和人数压对方反应；被道具卡住就立刻转，不要在门口排队。' },
  { term: '假打', alias: ['fake', '佯攻'], group: 'map', stage: '控图架位',
    plain: '一边佯攻骗回防，另一边真正进攻。',
    key: '佯攻要有脚步、道具甚至枪声才像真的；骗到回防后转点要快，不然对面会转回来。' },
  { term: '转点', alias: ['rotate'], group: 'map', stage: '控图架位',
    plain: '一路打不进，立刻换到另一包点。',
    key: '转点要留人断后、清干净路上信息；一波人边走边跑动，等于全程报点。' },
  { term: '回防', alias: ['retake'], group: 'map', stage: '残局处理',
    plain: '对方下包后，防守方重新清点夺回包点。',
    key: '回防要带道具同步清，别一个个排队进点；先排威胁再拆包。' },
  { term: '道具逼位', alias: ['utility pressure'], group: 'map', stage: '首次接触',
    plain: '逼敌人交出技能或离开位置。',
    key: '逼位不一定是击杀，把他从优势角赶走就赚了；赶走后要立刻占住那个位置。' },
  { term: '封烟', alias: ['smoke'], group: 'map', stage: '控图架位',
    plain: '用烟雾切断敌方视野。',
    key: '烟是双向的：挡住别人也挡住自己；封完要确认自己这侧能不能先出来。' },
  { term: '丢闪', alias: ['flash'], group: 'map', stage: '首次接触',
    plain: '用闪光逼退或致盲敌人。',
    key: '闪之前先想队友视角会不会被白；瞬爆闪比长闪更难反应。' },
  { term: '单向烟', alias: ['one-way smoke'], group: 'map', stage: '控图架位',
    plain: '利用高低差制造只对自己有利的视野。',
    key: '你能看到对方的脚，对方看不到你；但对方可以混烟、猜点或用道具逼你出来，别一站到底。' },
  { term: '拖时间', alias: ['stall', 'time'], group: 'map', stage: '残局处理',
    plain: '下包后拖到爆能器引爆，或拖延回防。',
    key: '包没下时，时间站在防守方；包下了，时间站在进攻方。先判断自己站在哪边。' },

  // ---- 经济 ----
  { term: '手枪局', alias: ['pistol round'], group: 'economy', stage: '开局经济',
    plain: '换边或开局的第一回合。',
    key: '胜方约 3000 信用点、败方 1900；赢了也别一把梭哈，第三回合的全装往往比第二回合的虚胖更值钱。' },
  { term: '经济局', alias: ['eco', 'eco round', '存钱局'], group: 'economy', stage: '开局经济',
    plain: '存钱不起或只买少量装备，为下回合全起做准备。',
    key: '连败奖励第一败 1900、第二败 2400、第三败起 2900；经济局不是摆烂，是攒出一次装备碾压。' },
  { term: '半起', alias: ['force buy', '强起'], group: 'economy', stage: '开局经济',
    plain: '经济不足时强行买部分装备赌一波。',
    key: '一般留 2000 以上保证下回合还能全起；别买大狙这类一发掏空钱包的武器。' },
  { term: '全起', alias: ['full buy'], group: 'economy', stage: '开局经济',
    plain: '主武器、重甲和技能全部买齐。',
    key: '步枪 2900 加重甲 1000 等于 3900，技能还要另算；全队经济不同步，等于主动送优势。' },
  { term: '压制经济局', alias: ['anti-eco'], group: 'economy', stage: '开局经济',
    plain: '针对对面经济差的阵容打压制。',
    key: '对方大概率起手枪，别给他贴近捡枪的机会；赢了这一波，对方下一波才能起装。' },
  { term: '保枪', alias: ['save', '藏枪'], group: 'economy', stage: '残局处理',
    plain: '局势不利时藏起来保住武器。',
    key: '失败方奖励只有 1000，但把主武器留到下回合仍有价值；保枪不丢人，白给才丢人。' },
  { term: '起枪', alias: ['buy for teammate', '发枪'], group: 'economy', stage: '开局经济',
    plain: '队友给经济不足的玩家发枪。',
    key: '发枪前先算自己下回合够不够；全队一把好枪比两个人半装更值。' },
  { term: '低经济翻盘', alias: ['thrifty'], group: 'economy', stage: '开局经济',
    plain: '低经济阵容赢下全装对手。',
    key: '靠的是道具、位置和抓时机，不是枪硬；这类胜利最容易打崩对方经济。' },

  // ---- 残局与爆能器 ----
  { term: '残局', alias: ['clutch'], group: 'clutch', stage: '残局处理',
    plain: '作为最后存活者赢下回合。',
    key: '先数人数、看时间、看包，再决定打不打；1v2 以上要想法拆成单个对枪，别同时暴露给两条枪线。' },
  { term: '五杀', alias: ['ace'], group: 'clutch', stage: '交火之后',
    plain: '一个人完成单回合五次击杀。',
    key: '结果是五杀，过程未必是五次好决策；复盘看的是每次接战前的判断。' },
  { term: '全员击杀', alias: ['team ace'], group: 'clutch', stage: '交火之后',
    plain: '五名队友各拿到至少一个击杀。',
    key: '说明分工和补枪同步做得好，比一个人五杀更能复制。' },
  { term: '零阵亡胜局', alias: ['flawless'], group: 'clutch', stage: '交火之后',
    plain: '己方无人阵亡并赢下回合。',
    key: '通常意味着信息、道具和枪线全程领先，值得回看开局怎么做到的。' },
  { term: '下包', alias: ['plant', '安包'], group: 'clutch', stage: '残局处理',
    plain: '把爆能器安放到包点上。',
    key: '约 3 秒，全队各得 300 信用点，声音很大藏不住；下包后 45 秒引爆，时间站到进攻方这边。' },
  { term: '安全包', alias: ['safe plant'], group: 'clutch', stage: '残局处理',
    plain: '在掩体后安装爆能器，装包的人相对安全。',
    key: '职业语境里安全包是下下策：装的人安全，意味着拆的人也安全，进攻方反而没位置守包。' },
  { term: '拆包', alias: ['defuse', '真拆'], group: 'clutch', stage: '残局处理',
    plain: '长按操作拆除已安放的爆能器。',
    key: '完整 7 秒，可分成两段各 3.5 秒，中途打断保留一半进度；拆包声音很大，拆前先想好被打往哪躲。' },
  { term: '假拆', alias: ['fake defuse'], group: 'clutch', stage: '残局处理',
    plain: '按一下拆包发出声音再松手，骗敌人露身。',
    key: '骗到声音就要提前把准星架在他会出现的位置；只按不架，等于白送一次信息。' },
  { term: '偷包', alias: ['steal defuse'], group: 'clutch', stage: '残局处理',
    plain: '趁对方没注意包点时快速拆掉爆能器。',
    key: '拆包本身声音巨大，没有真正无声的偷拆；通常靠交火声盖住或对方人手不够。' },
  { term: '强拆', alias: ['force defuse'], group: 'clutch', stage: '残局处理',
    plain: '顶着对方火力强行拆除爆能器。',
    key: '只有在时间不够或对方确实没人能看包时才值；记得利用 7 秒可分两段的机制。' },
  { term: '爆能器', alias: ['spike', '包'], group: 'clutch', stage: '残局处理',
    plain: '爆破模式的核心目标，俗称「包」。',
    key: '进攻方下包后 45 秒引爆；包的状态决定残局里时间站在谁那边。' },

  // ---- 通用 ----
  { term: '终极技能', alias: ['ult', 'ultimate', '大招'], group: 'common', stage: '控图架位',
    plain: '充能满后释放的大招。',
    key: '大招节奏要提前规划；经济局也值得去抢能量球，为下一波全装回合攒技能。' },
  { term: '能量球', alias: ['orb', '球'], group: 'common', stage: '控图架位',
    plain: '地图上用于充能终极技能的球。',
    key: '位置固定、刷新有序，控图时顺手拿；别为了一个球把整条枪线让出去。' },
  { term: '技能道具', alias: ['utility', '道具'], group: 'common', stage: '控图架位',
    plain: '泛指特工技能和战术道具。',
    key: '烟、闪、火、探测各有用途；道具的价值在于逼位和同步，不在于自己拿击杀。' },
  { term: '时机差', alias: ['timing'], group: 'common', stage: '首次接触',
    plain: '抓住敌人技能、换弹或走位的时间差。',
    key: '听到换弹、技能真空或脚步停顿再动手，比硬碰硬划算；但也别为了等时机把时间耗光。' },
  { term: '送人头', alias: ['feed', '白给'], group: 'common', stage: '交火之后',
    plain: '没拿到任何收益就把人头送掉。',
    key: '每次阵亡问一句「这波给队伍留下了什么」，答不上来就是白给。' },
  { term: '白给', alias: ['feed', '免费人头'], group: 'common', stage: '交火之后',
    plain: '没信息、没队友、没道具就死了。',
    key: '和「送人头」同义；区别只在于白给更强调接战前条件根本不成立。' },
  { term: '抢人头', alias: ['ks', 'kill steal', 'KS'], group: 'common', stage: '交火之后',
    plain: '抢掉队友已经打残的人头。',
    key: '队友的经济和手感都受影响；多数情况下让补枪的人拿，比自己多 200 信用点更值。' },
];

function glossaryNorm(value) {
  return String(value === null || value === undefined ? '' : value).toLowerCase().replace(/[\s·・_-]/g, '');
}

function glossarySearch(query) {
  const q = glossaryNorm(query);
  if (!q) return [];
  return COACH_GLOSSARY.filter((entry) => (
    glossaryNorm(entry.term).includes(q)
    || (entry.alias || []).some((a) => glossaryNorm(a).includes(q))
    || glossaryNorm(entry.plain).includes(q)
  ));
}

function glossaryTerm(name) {
  const q = glossaryNorm(name);
  return COACH_GLOSSARY.find((entry) => (
    glossaryNorm(entry.term) === q || (entry.alias || []).some((a) => glossaryNorm(a) === q)
  )) || null;
}

function glossaryByGroup(groupId) {
  return COACH_GLOSSARY.filter((entry) => entry.group === groupId);
}

function glossaryByStage(stage) {
  return COACH_GLOSSARY.filter((entry) => entry.stage === stage);
}

function glossaryStats() {
  return {
    total: COACH_GLOSSARY.length,
    groups: COACH_GLOSSARY_GROUPS.map((g) => ({ ...g, count: glossaryByGroup(g.id).length })),
  };
}

const valoGlossaryApi = {
  COACH_GLOSSARY_GROUPS: COACH_GLOSSARY_GROUPS,
  COACH_GLOSSARY: COACH_GLOSSARY,
  glossarySearch, glossaryTerm, glossaryByGroup, glossaryByStage, glossaryStats,
};

if (typeof module !== 'undefined' && module.exports) module.exports = valoGlossaryApi;
if (typeof window !== 'undefined') window.ValoGlossary = valoGlossaryApi;
