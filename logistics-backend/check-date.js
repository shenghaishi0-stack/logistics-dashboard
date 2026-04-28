const mysql = require('mysql2/promise');

async function checkDateFormat() {
  const connection = await mysql.createConnection({
    host: 'localhost',
    port: 3306,
    user: 'root',
    password: '@www123',
    database: 'logistics'
  });

  try {
    console.log('=== 检查日期格式问题 ===');
    
    // 直接使用 DATE() 函数转换
    const [result] = await connection.execute(`
      SELECT 
        DATE(order.details->>"$.timeline[0].timestamp") as ship_date, 
        COUNT(*) as count
      FROM orders as \`order\`
      WHERE \`order\`.is_archived = 0
        AND \`order\`.details->>"$.timeline[0].timestamp" IS NOT NULL
        AND \`order\`.details->>"$.timeline[0].status" != 'pending'
        AND DATE(\`order\`.details->>"$.timeline[0].timestamp") >= '2026-04-18'
        AND DATE(\`order\`.details->>"$.timeline[0].timestamp") <= '2026-04-24'
      GROUP BY DATE(\`order\`.details->>"$.timeline[0].timestamp")
    `);
    
    console.log('原始结果:', result);
    
    // 模拟后端代码的处理
    const trendMap = {};
    for (let i = 0; i < 7; i++) {
      const d = new Date('2026-04-18');
      d.setDate(d.getDate() + i);
      const dateStr = d.toISOString().split('T')[0];
      trendMap[dateStr] = { date: dateStr, shippingCount: 0, exceptionCount: 0 };
    }
    
    console.log('\n初始化 trendMap:', trendMap);
    
    // 填充数据
    result.forEach(row => {
      console.log('处理行:', row.ship_date, typeof row.ship_date, row.count);
      const shipDate = row.ship_date;
      if (trendMap[shipDate]) {
        trendMap[shipDate].shippingCount = parseInt(row.count) || 0;
      } else {
        console.log('日期不匹配! trendMap 中没有:', shipDate);
        console.log('可用的 keys:', Object.keys(trendMap));
      }
    });
    
    console.log('\n最终 trendMap:', trendMap);

  } finally {
    await connection.end();
  }
}

checkDateFormat().catch(console.error);
