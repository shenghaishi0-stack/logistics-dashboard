const mysql = require('mysql2/promise');

async function checkOrders() {
  const connection = await mysql.createConnection({
    host: 'localhost',
    port: 3306,
    user: 'root',
    password: '@www123',
    database: 'logistics'
  });

  try {
    // 检查订单总数
    const [countResult] = await connection.execute('SELECT COUNT(*) as total FROM orders');
    console.log('订单总数:', countResult[0].total);

    // 检查未归档订单数
    const [activeResult] = await connection.execute('SELECT COUNT(*) as active FROM orders WHERE is_archived = 0');
    console.log('未归档订单数:', activeResult[0].active);

    // 检查有 timeline 数据的订单
    const [timelineResult] = await connection.execute('SELECT COUNT(*) as hasTimeline FROM orders WHERE details->>"$.timeline[0].timestamp" IS NOT NULL');
    console.log('有 timeline 时间戳的订单数:', timelineResult[0].hasTimeline);

    // 检查 EXCEPTION 状态的订单
    const [exceptionResult] = await connection.execute('SELECT COUNT(*) as exceptions FROM orders WHERE status = "EXCEPTION" AND is_archived = 0');
    console.log('异常状态订单数:', exceptionResult[0].exceptions);

    // 查看最近几条订单的 details 结构
    const [recentOrders] = await connection.execute('SELECT id, order_number, customer_name, status, details FROM orders LIMIT 3');
    console.log('\n最近订单示例:');
    recentOrders.forEach(order => {
      console.log('---');
      console.log('ID:', order.id);
      console.log('订单号:', order.order_number);
      console.log('客户:', order.customer_name);
      console.log('状态:', order.status);
      console.log('Details:', order.details ? JSON.stringify(order.details).substring(0, 200) : 'null');
    });

  } finally {
    await connection.end();
  }
}

checkOrders().catch(console.error);
