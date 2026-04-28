import { Injectable } from '@nestjs/common';
import { LOGISTICS_NAME_TO_CODE } from '../../common/constants/logistics-map.constant';

@Injectable()
export class TrackingNumberRecognitionService {
  /**
   * 优先根据物流公司名字获取编码（比猜单号更准！）
   */
  public getCodeByName(
    name: string,
  ): { carrierCode: string; carrierName: string } | null {
    if (!name) return null;

    const cleanName = name.trim();
    
    // 1. 首先尝试精确匹配
    const code = LOGISTICS_NAME_TO_CODE[cleanName];
    if (code) {
      return { carrierCode: code, carrierName: cleanName };
    }

    // 2. 遍历所有快递公司进行模糊匹配
    const logisticsNames = Object.keys(LOGISTICS_NAME_TO_CODE);
    // 按名称长度降序排序，优先匹配更长的名称（避免"通"匹配到"中通"而不是"圆通"）
    const sortedNames = logisticsNames.sort((a, b) => b.length - a.length);
    
    for (const logisticsName of sortedNames) {
      // 如果输入包含快递公司名称，或快递公司名称包含输入
      if (cleanName.includes(logisticsName) || logisticsName.includes(cleanName)) {
        const carrierCode = LOGISTICS_NAME_TO_CODE[logisticsName];
        return { carrierCode, carrierName: logisticsName };
      }
    }

    // 3. 特殊处理：常见简称匹配（作为后备）
    if (cleanName.includes('中通'))
      return { carrierCode: 'zhongtong', carrierName: '中通' };
    if (cleanName.includes('顺丰'))
      return { carrierCode: 'shunfeng', carrierName: '顺丰' };
    if (cleanName.includes('圆通'))
      return { carrierCode: 'yuantong', carrierName: '圆通' };
    if (cleanName.includes('申通'))
      return { carrierCode: 'shentong', carrierName: '申通' };
    if (cleanName.includes('韵达'))
      return { carrierCode: 'yunda', carrierName: '韵达' };
    if (cleanName.includes('极兔'))
      return { carrierCode: 'jito', carrierName: '极兔' };
    if (cleanName.includes('京东'))
      return { carrierCode: 'jd', carrierName: '京东' };
    if (cleanName.includes('EMS') || cleanName.includes('ems'))
      return { carrierCode: 'ems', carrierName: 'EMS' };
    if (cleanName.includes('德邦'))
      return { carrierCode: 'debangwuliu', carrierName: '德邦' };
    if (cleanName.includes('百世'))
      return { carrierCode: 'huitongkuaidi', carrierName: '百世' };
    if (cleanName.includes('天天'))
      return { carrierCode: 'tiantian', carrierName: '天天' };
    if (cleanName.includes('优速'))
      return { carrierCode: 'youshuwuliu', carrierName: '优速' };
    if (cleanName.includes('宅急送'))
      return { carrierCode: 'zhaijisong', carrierName: '宅急送' };
    if (cleanName.includes('邮政') || cleanName.includes('中国邮政'))
      return { carrierCode: 'youzhengguonei', carrierName: '邮政' };
    if (cleanName.includes('菜鸟'))
      return { carrierCode: 'cainiao', carrierName: '菜鸟' };
    if (cleanName.includes('苏宁'))
      return { carrierCode: 'suning', carrierName: '苏宁' };
    if (cleanName.includes('国美'))
      return { carrierCode: 'guomei', carrierName: '国美' };
    if (cleanName.includes('唯品会'))
      return { carrierCode: 'vipshop', carrierName: '唯品会' };
    if (cleanName.includes('当当'))
      return { carrierCode: 'dangdang', carrierName: '当当' };
    if (cleanName.includes('亚马逊'))
      return { carrierCode: 'amazon', carrierName: '亚马逊' };
    if (cleanName.includes('FedEx') || cleanName.includes('fedex') || cleanName.includes('联邦'))
      return { carrierCode: 'fedex', carrierName: 'FedEx' };
    if (cleanName.includes('UPS') || cleanName.includes('ups'))
      return { carrierCode: 'ups', carrierName: 'UPS' };
    if (cleanName.includes('DHL') || cleanName.includes('dhl'))
      return { carrierCode: 'dhl', carrierName: 'DHL' };
    if (cleanName.includes('TNT') || cleanName.includes('tnt'))
      return { carrierCode: 'tnt', carrierName: 'TNT' };

    return null;
  }

  /**
   * 识别单个物流单号
   */
  async recognizeTrackingNumber(
    trackingNumber: string,
  ): Promise<{ carrierCode: string; carrierName: string }> {
    try {
      const localRecognition =
        this.recognizeTrackingNumberLocally(trackingNumber);
      if (localRecognition) {
        console.log('使用本地规则识别成功:', localRecognition);
        return localRecognition;
      }

      throw new Error('无法识别该物流单号的快递公司');
    } catch (error) {
      console.error('识别物流单号失败:', error);
      throw error;
    }
  }

  /**
   * 使用本地规则识别物流单号
   */
  private recognizeTrackingNumberLocally(
    trackingNumber: string,
  ): { carrierCode: string; carrierName: string } | null {
    try {
      if (!trackingNumber || typeof trackingNumber !== 'string') {
        return null;
      }

      const normalizedNumber = trackingNumber.trim().toUpperCase();
      const cleanedNumber = normalizedNumber.replace(/[^0-9A-Z]/g, '');

      // 顺丰速运
      if (cleanedNumber.startsWith('SF') && /^[0-9A-Z]+$/.test(cleanedNumber)) {
        return { carrierCode: 'shunfeng', carrierName: '顺丰速运' };
      } else if (
        /^[0-9]+$/.test(cleanedNumber) &&
        (cleanedNumber.length === 12 || cleanedNumber.length === 15)
      ) {
        return { carrierCode: 'shunfeng', carrierName: '顺丰速运' };
      }

      // 圆通速递
      if (
        (cleanedNumber.startsWith('YT') && cleanedNumber.length >= 12) ||
        (cleanedNumber.length === 10 && /^[0-9]+$/.test(cleanedNumber))
      ) {
        return { carrierCode: 'yuantong', carrierName: '圆通速递' };
      }

      // 京东物流
      if (cleanedNumber.startsWith('JD') && cleanedNumber.length >= 10) {
        return { carrierCode: 'jd', carrierName: '京东物流' };
      }

      // 跨越速运
      if (
        cleanedNumber.startsWith('KY') &&
        cleanedNumber.length >= 10 &&
        cleanedNumber.length <= 15
      ) {
        return { carrierCode: 'kuayue', carrierName: '跨越速运' };
      }

      // 中通快递
      if (
        /^[0-9]+$/.test(cleanedNumber) &&
        (cleanedNumber.length === 12 || cleanedNumber.length === 14)
      ) {
        return { carrierCode: 'zhongtong', carrierName: '中通快递' };
      }

      // 申通快递
      if (
        /^[0-9]+$/.test(cleanedNumber) &&
        (cleanedNumber.length === 12 || cleanedNumber.length === 13)
      ) {
        return { carrierCode: 'shentong', carrierName: '申通快递' };
      }

      // 韵达快递
      if (
        /^[0-9]+$/.test(cleanedNumber) &&
        cleanedNumber.length === 13
      ) {
        return { carrierCode: 'yunda', carrierName: '韵达快递' };
      }

      // 极兔速递
      if (
        cleanedNumber.startsWith('JT') &&
        cleanedNumber.length >= 12
      ) {
        return { carrierCode: 'jito', carrierName: '极兔速递' };
      }

      // 德邦物流
      if (
        cleanedNumber.startsWith('DB') &&
        cleanedNumber.length >= 10
      ) {
        return { carrierCode: 'debangwuliu', carrierName: '德邦' };
      }

      return null;
    } catch (error) {
      console.error('本地识别失败:', error);
      return null;
    }
  }
}
