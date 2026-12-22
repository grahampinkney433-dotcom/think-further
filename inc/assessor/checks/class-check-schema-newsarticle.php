<?php
/**
 * URL Assessor check: checks NewsArticle markup.
 *
 * @package ThinkFurther
 */

if ( ! defined( 'ABSPATH' ) && ! defined( 'TF_ASSESS_TESTING' ) ) {
	exit;
}

class Tf_Assess_Check_Schema_Newsarticle extends Tf_Assess_Schema_Check {

	public $name  = 'NewsArticle markup';
	public $badge = 'google-guidance';

	protected function expect( Tf_Assess_Context $ctx ) {
		return array(
			array( 'label' => 'NewsArticle', 'types' => array( 'NewsArticle', 'AnalysisNewsArticle', 'ReportageNewsArticle', 'OpinionNewsArticle', 'ReviewNewsArticle', 'LiveBlogPosting' ), 'required' => array( 'headline', 'author.name|author.@id', 'datePublished' ), 'recommended' => array( 'dateModified', 'image', 'author.url', 'publisher' ) ),
		);
	}
}
