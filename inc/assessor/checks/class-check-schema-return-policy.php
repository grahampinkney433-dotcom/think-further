<?php
/**
 * URL Assessor check: checks the return policy in markup.
 *
 * @package ThinkFurther
 */

if ( ! defined( 'ABSPATH' ) && ! defined( 'TF_ASSESS_TESTING' ) ) {
	exit;
}

class Tf_Assess_Check_Schema_Return_Policy extends Tf_Assess_Schema_Check {

	public $name  = 'Return policy markup';
	public $badge = 'google-guidance';

	protected function expect( Tf_Assess_Context $ctx ) {
		return array(
			array( 'label' => 'MerchantReturnPolicy', 'types' => array( 'MerchantReturnPolicy' ), 'required' => array( 'applicableCountry', 'returnPolicyCategory' ), 'recommended' => array( 'merchantReturnDays', 'returnFees|returnShippingFeesAmount', 'returnMethod' ), 'missing' => 'warn' ),
		);
	}
}
