const mysql = require('mysql2/promise');

async function showFirstLogisticsInfo() {
  const connection = await mysql.createConnection({
    host: 'localhost',
    port: 3306,
    user: 'root',
    password: '@www123',
    database: 'logistics'
  });

  try {
    // 获取一个订单的完整 details
    const [orders] = await connection.execute(`
      SELECT id, order_number, customer_name, status, details
      FROM orders 
      WHERE is_archived = 0 
        AND details IS NOT NULL
        AND details->>"$.timeline" IS NOT NULL
      LIMIT 1
    `);

    if (orders.length > 0) {
      console.log('=== 订单基本信息 ===');
      console.log('订单ID:', orders[0].id);
      console.log('订单号:', orders[0].order_number);
      console.log('客户名称:', orders[0].customer_name);
      console.log('订单状态:', orders[0].status);
      
      console.log('\n=== 完整 details JSON ===');
      console.log(JSON.stringify(orders[0].details, null, 2));
      
      console.log('\n=== 第一条物流信息 (timeline[0]) ===');
      const timeline = orders[0].details?.timeline;
      if (timeline && timeline.length > 0) {
        console.log(JSON.stringify(timeline[0], null, 2));
        
        console.log('\n=== 关键字段解析 ===');
        console.log('时间戳 timestamp:', timeline[0].timestamp);
        console.log('状态 status:', timeline[0].status);
        console.log('类型 type:', timeline[0].type);
        console.log('时间 time:', timeline[0].time);
      } else {
        console.log('该订单没有物流信息');
      }
    } else {
      console.log('没有找到符合条件的订单');
    }

    // 再展示几条不同状态的订单
    console.log('\n\n=== 不同状态订单的 timeline[0] 对比 ===');
    const [multiOrders] = await connection.execute(`
      SELECT id, order_number, status, 
             details->>"$.timeline[0].timestamp" as timeline_timestamp,
             details->>"$.timeline[0].status" as timeline_status,
             details->>"$.timeline[0].type" as timeline_type,
             details->>"$.timeline[0].time" as timeline_time
      FROM orders 
      WHERE is_archived = 0 
        AND details IS NOT NULL
        AND details->>"$.timeline[0].timestamp" IS NOT NULL
      LIMIT 5
    `);
    
    multiOrders.forEach(o => {
      console.log('---');
      console.log(`订单ID: ${o.id}, 订单号: ${o.order_number}`);
      console.log(`订单表状态: ${o.status}`);
      console.log(`timeline[0].timestamp: ${o.timeline_timestamp}`);
      console.log(`timeline[0].status: ${o.timeline_status}`);
      console.log(`timeline[0].type: ${o.timeline_type}`);
      console.log(`timeline[0].time: ${o.timeline_time}`);
    });

  } finally {
    await connection.end();
  }
}

showFirstLogisticsInfo().catch(console.error);
